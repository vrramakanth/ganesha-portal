// How many calls to Google each request makes, measured against an in-memory
// Sheet of realistic size (see helpers/fakeSheets.js). Every call costs real
// time on Apps Script, so these limits stop a change from quietly making the
// app slower. A failure here means: look at what the change reads or writes.
const test = require("node:test");
const assert = require("node:assert/strict");
const { build, realisticSeed } = require("./helpers/fakeSheets");

function seed(name, headers) {
  const rows = realisticSeed(name, headers);
  const at = (c) => headers.indexOf(c);
  rows.forEach((r, i) => {
    if (name === "Transactions") { r[at("status")] = ["SUCCESS", "MANUAL_REVIEW", "FAILED", "VERIFIED"][i % 4]; r[at("amount")] = 100 + (i % 7) * 50; }
    if (name === "Entitlements") { r[at("status")] = ["ACTIVE", "MANUAL_REVIEW", "PENDING"][i % 3]; r[at("allocated_quantity")] = (i % 4) + 1; r[at("redeemed_quantity")] = i % 3; }
    if (name === "Volunteers") r[at("status")] = i % 2 ? "ACTIVE" : "PENDING";
    if (name === "Events") r[at("registration_deadline")] = i % 5 === 0 ? "2026-12-08T10:00:00.000Z" : "";
  });
  return rows;
}
const as = (permissions) => ({ email: "o@example.com", name: "O", isSuperAdmin: false, permissions });
function world() {
  const w = build({ seed });
  w.ctx.verifyVolunteerToken = () => as(["Finance", "Events", "Operations"]);
  return w;
}
const dashboard = { action: "volunteer.dashboard", idToken: "t" };

test("dashboard: reads only the columns it needs, and gives the same numbers as reading everything", () => {
  const w = world();
  const fast = w.measure(dashboard);
  assert.ok(fast.reply.ok, fast.reply.error);
  assert.ok(fast.cellsRead < 25000, `dashboard read ${fast.cellsRead} cells`);

  // Same answer when the helper reads whole sheets, as it did before.
  const slow = world();
  slow.ctx.rowsToObjectsCols_ = (sheet) => slow.ctx.rowsToObjects(sheet);
  const full = slow.measure(dashboard);
  assert.ok(full.cellsRead > fast.cellsRead * 3);
  assert.deepEqual(JSON.parse(JSON.stringify(fast.reply)), JSON.parse(JSON.stringify(full.reply)));
});

test("public stats: same numbers from far fewer cells", () => {
  const a = world().measure({ action: "stats.public" });
  const b = world();
  b.ctx.rowsToObjectsCols_ = (sheet) => b.ctx.rowsToObjects(sheet);
  const c = b.measure({ action: "stats.public" });
  assert.ok(a.reply.ok && c.reply.ok);
  assert.ok(a.cellsRead < c.cellsRead / 2, `${a.cellsRead} vs ${c.cellsRead}`);
  assert.deepEqual(JSON.parse(JSON.stringify(a.reply)), JSON.parse(JSON.stringify(c.reply)));
});

test("a write to an unrelated sheet leaves the dashboard cache alone", () => {
  const w = world();
  w.measure(dashboard); // fills the cache
  // Answers, RSVPs and sign-ups are busy, and none of them feed the dashboard.
  const rsvp = w.measure({ action: "events.rsvp", eventId: "EVT-1", response: "YES" }, { warm: true });
  assert.ok(rsvp.reply.ok, rsvp.reply.error);
  const flat = w.measure({ action: "events.flat.set", eventId: "EVT-3", block: "A", flatNumber: "103", participating: "true", kids: 0 }, { warm: true });
  assert.ok(flat.reply.ok, flat.reply.error);
  const again = w.measure(dashboard, { warm: true });
  assert.ok(again.calls <= 3, `dashboard was rebuilt (${again.calls} calls)`);
});

test("a change to a column the dashboard reads refreshes it; one it doesn't read does not", () => {
  const w = world();
  w.measure(dashboard);
  w.resetExecution();
  const events = w.ctx.getSheet("Events");
  w.ctx.ensureColumn(events, "rsvp_yes"); // added on the first RSVP, as in real life
  w.ctx.updateRowFields(events, 2, { rsvp_yes: 5 }); // not read by the dashboard
  assert.ok(w.measure(dashboard, { warm: true }).calls <= 3, "an RSVP count must not rebuild the dashboard");
  w.resetExecution();
  w.ctx.updateRowFields(w.ctx.getSheet("Events"), 2, { registration_deadline: "2026-12-09" }); // read by the dashboard
  assert.ok(w.measure(dashboard, { warm: true }).calls > 10, "a changed deadline must rebuild the dashboard");
});

test("a write to a sheet the dashboard is built from does refresh it", () => {
  const w = world();
  w.measure(dashboard);
  w.resetExecution();
  const sheet = w.ctx.getSheet("Transactions");
  w.ctx.appendObject(sheet, { transaction_id: "T-new", status: "SUCCESS", amount: 500 });
  const after = w.measure(dashboard, { warm: true });
  assert.ok(after.calls > 10, "dashboard should have been rebuilt after a payment was recorded");
});

test("festival info reads the shared cache once, not once per setting", () => {
  const w = world();
  w.measure({ action: "festival.get" }); // fills it
  const warm = w.measure({ action: "festival.get" }, { warm: true });
  assert.ok(warm.calls <= 3, `festival.get made ${warm.calls} calls`);
});

test("changing a setting is seen straight away within the same request", () => {
  const w = world();
  w.resetExecution();
  assert.equal(w.ctx.getConfig("setting_1", "none"), "value");
  w.ctx.setConfig("setting_1", "Christmas");
  assert.equal(w.ctx.getConfig("setting_1", "none"), "Christmas");
});

test("a flat's answer stays within its call budget", () => {
  const w = world();
  const cold = w.measure({ action: "events.flat.set", eventId: "EVT-3", block: "A", flatNumber: "103", participating: "true", kids: 0 });
  assert.ok(cold.reply.ok, cold.reply.error);
  assert.ok(cold.calls <= 32, `flat answer made ${cold.calls} calls`);
  assert.ok(cold.counts.openById === 1, "the spreadsheet should be opened once per request");
});

test("no request opens the spreadsheet more than once", () => {
  const w = world();
  for (const params of [{ action: "events.list" }, { action: "festival.get" }, { action: "stats.public" }, dashboard, { action: "volunteer.events.registrations.all", idToken: "t" }]) {
    const m = w.measure(params);
    assert.ok(m.counts.openById <= 1, `${params.action} opened the spreadsheet ${m.counts.openById} times`);
  }
});
