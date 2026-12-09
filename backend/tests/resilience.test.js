// Behaviour that must hold when many people use the app at once or a phone
// sends the same thing twice: no duplicate sign-ups or counts, no duplicate
// ids, organiser lists that are fast but never stale, and a cache warmer.
const test = require("node:test");
const assert = require("node:assert/strict");
const { build, realisticSeed } = require("./helpers/fakeSheets");

function seed(name, headers) {
  const rows = realisticSeed(name, headers);
  const at = (c) => headers.indexOf(c);
  rows.forEach((r, i) => {
    if (name === "Events") { r[at("fee")] = 0; r[at("capacity")] = i === 1 ? 2 : ""; r[at("registration_deadline")] = ""; r[at("sub_categories")] = ""; if (i === 3) r[at("category")] = "Cultural"; }
    if (name === "Transactions") { r[at("status")] = ["SUCCESS", "MANUAL_REVIEW", "FAILED", "VERIFIED"][i % 4]; r[at("amount")] = 100 + (i % 7) * 50; }
    if (name === "Event Registrations") { r[at("status")] = i % 10 === 0 ? "PENDING_REVIEW" : "CONFIRMED"; r[at("event_id")] = `EVT-${(i % 12) + 1}`; }
    if (name === "Entitlements") r[at("status")] = "ACTIVE";
    if (name === "Volunteers") r[at("status")] = "ACTIVE";
  });
  return rows;
}
function world() {
  const w = build({ seed });
  w.ctx.verifyVolunteerToken = () => ({ email: "o@example.com", name: "O", isSuperAdmin: false, permissions: ["Finance", "Events", "Operations"] });
  return w;
}
const person = { block: "A", flatNumber: "101", mobile: "9876543210", participantName: "Riya" };
const register = (w, extra = {}) =>
  w.measure({ action: "events.register", eventId: "EVT-1", ...person, ...extra });
const regCount = (w) => w.sheets["Event Registrations"].rows.length;

// ---------- the same sign-up sent twice ----------
test("the same registration sent twice is stored once", () => {
  const w = world();
  const before = regCount(w);
  const first = register(w, { requestId: "req-aaaa-1111" });
  const second = register(w, { requestId: "req-aaaa-1111" });
  assert.ok(first.reply.ok, first.reply.error);
  assert.ok(second.reply.ok, second.reply.error);
  assert.equal(regCount(w), before + 1);
  assert.equal(first.reply.data.registration_id, second.reply.data.registration_id);
});

test("different sign-ups, or none with an id, are all stored", () => {
  const w = world();
  const before = regCount(w);
  register(w, { requestId: "req-aaaa-1111" });
  register(w, { requestId: "req-bbbb-2222" });
  register(w, {}); // an older page sends no id: behaves as before
  register(w, {});
  assert.equal(regCount(w), before + 4);
});

test("the same RSVP tap sent twice counts once; separate taps count separately", () => {
  const w = world();
  const tap = (id) => w.measure({ action: "events.rsvp", eventId: "EVT-1", response: "YES", requestId: id }, { warm: true });
  const a = tap("rsvp-aaaa-1111");
  const again = tap("rsvp-aaaa-1111");
  assert.ok(a.reply.ok, a.reply.error);
  assert.equal(again.reply.data.rsvpYes, a.reply.data.rsvpYes);
  assert.equal(tap("rsvp-bbbb-2222").reply.data.rsvpYes, a.reply.data.rsvpYes + 1);
  assert.equal(w.measure({ action: "events.rsvp", eventId: "EVT-1", response: "YES" }, { warm: true }).reply.data.rsvpYes, a.reply.data.rsvpYes + 2);
});

// ---------- ids, capacity and the lock ----------
test("the next id and the capacity check are taken under the lock; the song upload is not", () => {
  const w = world();
  let inLock = false;
  const log = [];
  const realLock = w.ctx.withLock;
  w.ctx.withLock = (fn) => { inLock = true; try { return realLock(fn); } finally { inLock = false; } };
  const realId = w.ctx.generateRegistrationId;
  w.ctx.generateRegistrationId = () => { log.push(["id", inLock]); return realId(); };
  const realCount = w.ctx.countRegistrations;
  w.ctx.countRegistrations = (id) => { log.push(["count", inLock]); return realCount(id); };
  w.ctx.saveSongFile = () => { log.push(["song", inLock]); return "https://drive.example/song.mp3"; };
  w.measure({ action: "events.register", eventId: "EVT-2", ...person, subCategory: "Dance" }); // capacity-limited event
  w.measure({ action: "events.register", eventId: "EVT-4", ...person, subCategory: "Dance", song: "AAAA", songMimeType: "audio/mpeg" });
  for (const [what, locked] of log) {
    assert.equal(locked, what !== "song", `${what} ran ${locked ? "inside" : "outside"} the lock`);
  }
  assert.ok(log.some(([what]) => what === "song"), "the song should have been uploaded");
  const song = w.sheets["Event Registrations"].rows.at(-1);
  assert.ok(song.includes("https://drive.example/song.mp3"), "the uploaded song's link should be saved on the row");
});

test("two sign-ups never get the same id, and a full event stays full", () => {
  const w = world();
  const ids = new Set();
  for (let i = 0; i < 5; i++) {
    const r = w.measure({ action: "events.register", eventId: "EVT-1", ...person, participantName: `Kid ${i}` });
    assert.ok(r.reply.ok, r.reply.error);
    ids.add(r.reply.data.registration_id);
  }
  assert.equal(ids.size, 5);
  // EVT-2 holds 2 and the seed already has registrations for it
  const full = w.measure({ action: "events.register", eventId: "EVT-2", ...person });
  assert.equal(full.reply.ok, false);
  assert.equal(full.reply.error, "REGISTRATION_FULL");
});

test("counting a full event reads two columns, not the whole sheet", () => {
  const w = world();
  w.resetExecution();
  const before = w.stats.cellsRead;
  w.ctx.countRegistrations("EVT-2");
  assert.ok(w.stats.cellsRead - before <= 3500, `${w.stats.cellsRead - before} cells`);
});

// ---------- organiser lists ----------
const lists = [
  ["volunteer.events.registrations.all", "Event Registrations"],
  ["volunteer.transactions", "Transactions"],
];
for (const [action, sheetName] of lists) {
  test(`${action}: second load is cached, identical, and larger than one cache value`, () => {
    const w = world();
    const cold = w.measure({ action, idToken: "t" });
    assert.ok(cold.reply.ok, cold.reply.error);
    assert.ok(JSON.stringify(cold.reply.data).length > 100 * 1024, "the list should be big enough to need pieces");
    const warm = w.measure({ action, idToken: "t" }, { warm: true });
    assert.deepEqual(warm.reply.data, cold.reply.data);
    assert.equal(warm.cellsRead, 0);
    assert.equal(warm.counts.openById, 0, "a cached list should not open the spreadsheet");
    assert.ok(warm.calls <= 8, `warm load made ${warm.calls} calls`);
  });
}

test("a registration change shows in the list at once, and an unrelated write does not empty it", () => {
  const w = world();
  w.measure({ action: "volunteer.events.registrations.all", idToken: "t" });
  // an unrelated write (an RSVP) leaves it alone
  w.measure({ action: "events.rsvp", eventId: "EVT-1", response: "YES" }, { warm: true });
  assert.equal(w.measure({ action: "volunteer.events.registrations.all", idToken: "t" }, { warm: true }).cellsRead, 0);
  // approving a registration refreshes it
  const rows = w.measure({ action: "volunteer.events.registrations.pending", idToken: "t" }, { warm: true }).reply.data;
  assert.ok(rows.length > 0);
  const id = rows[0].registration_id;
  const approved = w.measure({ action: "volunteer.events.registrations.approve", idToken: "t", registrationId: id }, { warm: true });
  assert.ok(approved.reply.ok, approved.reply.error);
  const after = w.measure({ action: "volunteer.events.registrations.all", idToken: "t" }, { warm: true });
  assert.ok(after.cellsRead > 0, "the list should have been re-read after the change");
  assert.equal(after.reply.data.find((r) => r.registration_id === id).status, "CONFIRMED");
});

test("a half-stored list is never used", () => {
  const w = world();
  const first = w.measure({ action: "volunteer.transactions", idToken: "t" });
  // lose one piece of the cached list, as an eviction would
  const piece = [...w.cacheStore.keys()].find((k) => /^rows_Transactions_.+_1$/.test(k));
  assert.ok(piece, "expected a multi-piece list");
  w.cacheStore.delete(piece);
  const again = w.measure({ action: "volunteer.transactions", idToken: "t" }, { warm: true });
  assert.deepEqual(again.reply.data, first.reply.data);
  assert.ok(again.cellsRead > 0, "it should have read the sheet again");
});

// ---------- counters ----------
test("a sign-up's id counter does not empty the dashboard", () => {
  const w = world();
  const dashboard = { action: "volunteer.dashboard", idToken: "t" };
  w.measure({ action: "events.register", eventId: "EVT-1", ...person }); // creates the counter row, once
  w.measure(dashboard);
  const r = w.measure({ action: "events.register", eventId: "EVT-1", ...person, participantName: "Second" }, { warm: true });
  assert.ok(r.reply.ok, r.reply.error);
  assert.ok(w.measure(dashboard, { warm: true }).calls <= 3, "a sign-up must not rebuild the dashboard");
});

// ---------- the cache warmer ----------
test("the warmer fills every shared cache, so the first visitor is as fast as the next", () => {
  const w = world();
  w.resetExecution();
  w.ctx.warmCaches();
  for (const params of [{ action: "events.list" }, { action: "festival.get" }, { action: "blocks.list" }, { action: "announcements.list" }, { action: "stats.public" }, { action: "volunteer.dashboard", idToken: "t" }]) {
    const m = w.measure(params, { warm: true });
    assert.ok(m.reply.ok, `${params.action}: ${m.reply.error}`);
    assert.ok(m.calls <= 3, `${params.action} made ${m.calls} calls after warming`);
  }
});

test("caches live longer while the warmer is running, and go back to normal when it stops", () => {
  const w = world();
  w.measure({ action: "events.list" }); // no warmer yet
  assert.equal(w.ttls.get("events_rows"), 30);
  w.resetExecution();
  w.ctx.warmCaches();
  assert.equal(w.ttls.get("events_rows"), 900);
  assert.equal(w.ttls.get("blocks_rows"), 900);
  // the marker expires: lifetimes drop back
  w.cacheStore.delete("warmer_alive");
  w.measure({ action: "events.list" });
  assert.equal(w.ttls.get("events_rows"), 30);
});

test("one failing step does not stop the others", () => {
  const w = world();
  w.ctx.listBlocks = () => { throw new Error("boom"); };
  w.resetExecution();
  assert.doesNotThrow(() => w.ctx.warmCaches());
  assert.ok(w.cacheStore.has("events_rows") && w.cacheStore.has("public_stats"));
});

// ---------- what the public events list shows ----------
test("the public events list leaves out organiser emails and token codes, but the backend still has them", () => {
  const w = world();
  const events = w.sheets["Events"];
  const at = (c) => events.headers.indexOf(c);
  events.rows[0][at("contact_volunteer")] = "organiser@example.com";
  events.rows[0][at("token_code")] = "DIN-CODE";
  const listed = w.measure({ action: "events.list" });
  assert.ok(listed.reply.ok, listed.reply.error);
  assert.ok(listed.reply.data.length > 0);
  for (const event of listed.reply.data) {
    assert.equal("contact_volunteer" in event, false);
    assert.equal("token_code" in event, false);
  }
  assert.ok(!JSON.stringify(listed.reply).includes("organiser@example.com"));
  assert.equal(listed.reply.data[0].event_id, "EVT-1"); // the rest of the row is intact
  // internal use is unchanged: dinner tokens are still built from the code
  w.resetExecution();
  assert.equal(w.ctx.getEvent("EVT-1").token_code, "DIN-CODE");
  assert.equal(w.ctx.getEvent("EVT-1").contact_volunteer, "organiser@example.com");
});

// ---------- a picture picked from the organiser's own device ----------
test("an event picture is stored in Drive and an address that serves it is returned", () => {
  const w = world();
  const made = [];
  w.ctx.getOrCreateFolder = (_parent, name) => ({ name, createFile: (blob) => { made.push({ folder: name, blob }); return { getId: () => "FILE123", setSharing: () => {} }; } });
  w.ctx.DriveApp = { getRootFolder: () => ({}), Access: { ANYONE_WITH_LINK: 1 }, Permission: { VIEW: 1 } };
  w.ctx.Utilities = { ...w.ctx.Utilities, base64Decode: (s) => Array.from(Buffer.from(s, "base64")), newBlob: (bytes, type, name) => ({ bytes, type, name }) };
  const ok = w.measure({ action: "volunteer.events.uploadImage", idToken: "t", image: Buffer.from("fake picture").toString("base64"), mimeType: "image/jpeg" });
  assert.ok(ok.reply.ok, ok.reply.error);
  assert.equal(ok.reply.data.url, "https://drive.google.com/thumbnail?id=FILE123&sz=w1200");
  assert.equal(made[0].folder, "Event Pictures");
  assert.equal(made[0].blob.type, "image/jpeg");
});

test("event pictures: only images, only organisers, nothing huge or empty", () => {
  const w = world();
  const up = (extra) => w.measure({ action: "volunteer.events.uploadImage", idToken: "t", image: "AAAA", mimeType: "image/png", ...extra });
  assert.match(up({ mimeType: "text/html" }).reply.error, /JPEG, PNG or WebP/);
  assert.match(up({ mimeType: "application/pdf" }).reply.error, /JPEG, PNG or WebP/);
  assert.match(up({ image: "" }).reply.error, /Choose a picture/);
  assert.match(up({ image: "A".repeat(6 * 1024 * 1024) }).reply.error, /too large/);
  // someone without the Events permission is turned away
  w.ctx.verifyVolunteerToken = () => ({ email: "f@example.com", name: "F", isSuperAdmin: false, permissions: ["Finance"] });
  assert.match(up({}).reply.error, /Events/);
  // and it needs a sign-in at all
  assert.equal(w.ctx.read("ROUTES")["volunteer.events.uploadImage"].auth, true);
});

test("the hero image upload still gets its usual 1000-pixel address", () => {
  const w = world();
  w.ctx.getOrCreateFolder = () => ({ createFile: () => ({ getId: () => "H1", setSharing: () => {} }) });
  w.ctx.DriveApp = { getRootFolder: () => ({}), Access: { ANYONE_WITH_LINK: 1 }, Permission: { VIEW: 1 } };
  w.ctx.Utilities = { ...w.ctx.Utilities, base64Decode: () => [1], newBlob: () => ({}) };
  assert.equal(w.ctx.uploadDriveImage("Branding", "AA", "image/png", "hero"), "https://drive.google.com/thumbnail?id=H1&sz=w1000");
});

// ---------- the home page picture ----------
function driveWorld() {
  const w = world();
  w.ctx.getOrCreateFolder = () => ({ createFile: () => ({ getId: () => "HOME1", setSharing: () => {} }) });
  w.ctx.DriveApp = { getRootFolder: () => ({}), Access: { ANYONE_WITH_LINK: 1 }, Permission: { VIEW: 1 } };
  w.ctx.Utilities = { ...w.ctx.Utilities, base64Decode: () => [1], newBlob: () => ({}) };
  return w;
}
const festivalInfo = (w) => w.measure({ action: "festival.get" }, { warm: false }).reply.data;

test("the home page picture is part of the public festival info, blank until set", () => {
  const w = world();
  const info = festivalInfo(w);
  assert.equal(info.home_image_url, "");
});

test("uploading a home page picture stores it in Drive and in the settings", () => {
  const w = driveWorld();
  const done = w.measure({ action: "volunteer.branding.uploadHomeImage", idToken: "t", image: "AAAA", mimeType: "image/jpeg" });
  assert.ok(done.reply.ok, done.reply.error);
  assert.equal(done.reply.data.homeImageUrl, "https://drive.google.com/thumbnail?id=HOME1&sz=w1400");
  assert.equal(festivalInfo(w).home_image_url, "https://drive.google.com/thumbnail?id=HOME1&sz=w1400");
});

test("a picture can be typed into the settings by hand, and sending none clears it", () => {
  const w = driveWorld();
  w.ctx.setConfig("home_image_url", "/images/christmas-calendar-2026.jpg");
  w.resetExecution();
  assert.equal(festivalInfo(w).home_image_url, "/images/christmas-calendar-2026.jpg");
  const cleared = w.measure({ action: "volunteer.branding.uploadHomeImage", idToken: "t", image: "" });
  assert.ok(cleared.reply.ok, cleared.reply.error);
  assert.equal(festivalInfo(w).home_image_url, "");
});

test("home page picture: only images, only organisers with Operations, nothing huge", () => {
  const w = driveWorld();
  const up = (extra) => w.measure({ action: "volunteer.branding.uploadHomeImage", idToken: "t", image: "AAAA", mimeType: "image/png", ...extra });
  assert.match(up({ mimeType: "text/html" }).reply.error, /JPEG, PNG or WebP/);
  assert.match(up({ image: "A".repeat(6 * 1024 * 1024) }).reply.error, /too large/);
  w.ctx.verifyVolunteerToken = () => ({ email: "f@example.com", name: "F", isSuperAdmin: false, permissions: ["Events"] });
  assert.match(up({}).reply.error, /Operations/);
  assert.equal(w.ctx.read("ROUTES")["volunteer.branding.uploadHomeImage"].auth, true);
});
