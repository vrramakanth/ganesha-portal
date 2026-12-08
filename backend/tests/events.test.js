const test = require("node:test");
const assert = require("node:assert/strict");
const { loadBackend, ApiError } = require("./helpers/load");

/** A backend whose registration sheet is a plain array, so the real event logic runs. */
function backendWithRegistrations(event) {
  const rows = [];
  const audit = [];
  const ctx = loadBackend();
  Object.assign(ctx, {
    requireFestivalActive: () => {},
    getEvent: () => event,
    countRegistrations: () => 0,
    validateBlock: () => {},
    upsertResident: () => ({ resident_id: "RES1" }),
    generateRegistrationId: () => "R" + (rows.length + 1),
    appendObject: (_sheet, o) => rows.push({ ...o }),
    getSheet: () => ({}),
    ensureColumn: () => {},
    requirePermission: () => {},
    withLock: (f) => f(),
    findRowIndexById: (_s, key, id) => rows.findIndex((r) => r[key] === id),
    getRowObject: (_s, i) => ({ ...rows[i] }),
    updateRowFields: (_s, i, fields) => Object.assign(rows[i], fields),
    logAudit: (...a) => audit.push(a),
  });
  return { ctx, rows, audit };
}

const STALL =
  "Stall: Lemonade\nKids at stall: 2\nTables: 1\nChairs: 2\nPower: No\nTable fee due: 150\nPayment ref: none yet";
const sign = { eventId: "E1", participantName: "Riya", participantAge: 9, block: "A", flatNumber: "101", mobile: "9999999999" };

test("a Kids Stall sign-up keeps its stall type and answers", () => {
  const { ctx, rows } = backendWithRegistrations({ event_id: "E1", status: "OPEN", category: "Kids Stall", fee: 0 });
  ctx.registerForEvent({ ...sign, subCategory: "Drinks", comments: STALL });
  assert.equal(rows[0].comments, STALL);
  assert.equal(rows[0].sub_category, "Drinks");
});

test("a General event sign-up stores no stall comments", () => {
  const { ctx, rows } = backendWithRegistrations({ event_id: "E1", status: "OPEN", category: "General", fee: 0 });
  ctx.registerForEvent({ ...sign, subCategory: "Drinks", comments: STALL });
  assert.equal(rows[0].comments, "");
  assert.equal(rows[0].sub_category, "");
});

test("stall payment flow: parent adds a reference, organiser verifies, parent cannot overwrite", () => {
  const { ctx, rows, audit } = backendWithRegistrations({ event_id: "E1", status: "OPEN", category: "Kids Stall", fee: 0 });
  ctx.registerForEvent({ ...sign, subCategory: "Drinks", comments: STALL });
  const id = rows[0].registration_id;

  ctx.addRegistrationPaymentRef({ registrationId: id, mobile: "9999999999", reference: "123456789012" });
  assert.match(rows[0].comments, /Payment ref: 123456789012/);

  assert.throws(() => ctx.addRegistrationPaymentRef({ registrationId: id, mobile: "1111111111", reference: "123456789012" }), /Unknown registration/);
  assert.throws(() => ctx.addRegistrationPaymentRef({ registrationId: id, mobile: "9999999999", reference: "x" }), /UPI reference/);

  ctx.recordRegistrationPayment({ email: "v@x.com" }, id, "123456789012");
  assert.match(rows[0].comments, /Payment verified: v@x.com/);

  ctx.addRegistrationPaymentRef({ registrationId: id, mobile: "9999999999", reference: "999999999999" });
  assert.match(rows[0].comments, /123456789012/);
  assert.doesNotMatch(rows[0].comments, /999999999999/);
  assert.ok(audit.length >= 1);
});

test("organiser edit of stall details keeps payment lines and follows the fee", () => {
  const { ctx, rows } = backendWithRegistrations({ event_id: "E1", status: "OPEN", category: "Kids Stall", fee: 0 });
  ctx.registerForEvent({ ...sign, subCategory: "Drinks", comments: STALL });
  const id = rows[0].registration_id;
  ctx.updateRegistrationStall({ email: "v@x.com" }, id, { stallType: "Games", idea: "Ring toss", kids: 3, tables: 2, chairs: 4, power: false, other: "shade", fee: 300 });
  const c = rows[0].comments;
  assert.match(c, /Stall: Ring toss/);
  assert.match(c, /Tables: 2/);
  assert.match(c, /Table fee due: 300/);
  assert.equal(rows[0].sub_category, "Games");
  assert.throws(() => ctx.updateRegistrationStall({ email: "v@x.com" }, id, { idea: "" }), /what the stall will be/);
});

test("event look fields: valid kept, invalid dropped, absent leaves the look alone", () => {
  const ctx = loadBackend();
  const a = ctx.extraEventFields_({ date: "2026-11-14", lookPrimary: "#1457c9", lookAccent: "red", lookDecor: "balloons", lookImage: "/images/a.jpg", feedbackChips: "Stalls, Tambola,\nFood,," });
  assert.equal(a.look_primary, "#1457c9");
  assert.equal(a.look_accent, "");
  assert.equal(a.look_decor, "balloons");
  assert.equal(a.look_image, "/images/a.jpg");
  assert.equal(a.feedback_chips, "Stalls, Tambola, Food");
  const bad = ctx.extraEventFields_({ date: "2026-11-14", lookImage: "javascript:alert(1)", lookDecor: "x" });
  assert.equal(bad.look_image, "");
  assert.equal(bad.look_decor, "");
  assert.equal("look_primary" in ctx.extraEventFields_({ date: "2026-11-14" }), false);
});

test("flat opt-in: children list is validated and cleaned", () => {
  const ctx = loadBackend();
  const ok = ctx.cleanChildren_([{ name: " Aarav ", age: "7", gender: "Boy" }]);
  assert.equal(ok[0].name, "Aarav");
  assert.equal(ok[0].age, 7);
  assert.throws(() => ctx.cleanChildren_([{ name: "", age: 5, gender: "Girl" }]), /enter a name/);
  assert.throws(() => ctx.cleanChildren_([{ name: "A", age: "x", gender: "Girl" }]), /age/);
  assert.throws(() => ctx.cleanChildren_([{ name: "A", age: 5, gender: "Robot" }]), /Boy, Girl or Other/);
  assert.throws(() => ctx.cleanChildren_(new Array(21).fill({ name: "A", age: 5, gender: "Boy" })), /up to 20/);
});

function flatBackend(event) {
  const rows = [];
  const ctx = loadBackend();
  Object.assign(ctx, {
    requireFestivalActive: () => {},
    getEvent: () => event,
    validateBlock: () => {},
    withLock: (f) => f(),
    getFlatParticipationSheet: () => ({}),
    ensureColumn: () => {},
    rowsToObjects: () => rows,
    // Sheets drops a leading apostrophe (it only forces text), so the mock does too
    appendObject: (_s, o) => rows.push(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === "string" ? v.replace(/^'/, "") : v]))),
    setRowFields_: (_s, i, f) => Object.assign(rows[i - 2], f),
    requirePermission: () => {},
  });
  return { ctx, rows };
}
const FLAT_EVENT = { event_id: "E9", status: "OPEN", category: "Flat Opt-in", optin_kid_details: "TRUE" };

test("flat opt-in with kid details stores the children, counts them, and needs a mobile", () => {
  const { ctx, rows } = flatBackend(FLAT_EVENT);
  const kids = [{ name: "Aarav", age: 7, gender: "Boy" }, { name: "Mia", age: 4, gender: "Girl" }];
  assert.throws(() => ctx.setFlatParticipation({ eventId: "E9", block: "A", flatNumber: "101", participating: true, children: kids }), /mobile/);
  const r = ctx.setFlatParticipation({ eventId: "E9", block: "A", flatNumber: "101", participating: true, children: kids, mobile: "9876543210" });
  assert.equal(r.kids, 2);
  assert.equal(JSON.parse(rows[0].children).length, 2);
  // answering again replaces the list
  ctx.setFlatParticipation({ eventId: "E9", block: "A", flatNumber: "101", participating: true, children: kids.slice(0, 1), mobile: "9876543210" });
  assert.equal(rows.length, 1);
  assert.equal(JSON.parse(rows[0].children).length, 1);
});

test("an event without kid details keeps the plain count", () => {
  const { ctx, rows } = flatBackend({ ...FLAT_EVENT, optin_kid_details: "" });
  const r = ctx.setFlatParticipation({ eventId: "E9", block: "A", flatNumber: "101", participating: true, kids: 3, children: [{ name: "x" }] });
  assert.equal(r.kids, 3);
  assert.equal(rows[0].children, undefined);
});

test("the kids list route is for signed-in organisers only", () => {
  const route = loadBackend().read("ROUTES")["volunteer.events.flat.kids"];
  assert.equal(route.auth, true);
});

test("setRowFields_ writes a whole row in two sheet calls", () => {
  const ctx = loadBackend();
  const calls = [];
  const row = ["E9", "A", "101", "TRUE", 1, "", ""];
  const range = { getValues: () => { calls.push("read"); return [row.slice()]; }, setValues: (v) => { calls.push("write"); range.written = v; } };
  const sheet = { getRange: () => range, getLastColumn: () => 7 };
  Object.assign(ctx, { getHeaders: () => ["event_id", "block", "flat_number", "participating", "kids", "children", "mobile"], invalidateDashboardCache_: () => {} });
  ctx.setRowFields_(sheet, 2, { kids: 3, mobile: "9876543210" });
  assert.deepEqual(calls, ["read", "write"]);
  assert.deepEqual([...range.written[0]], ["E9", "A", "101", "TRUE", 3, "", "9876543210"]);
  assert.throws(() => ctx.setRowFields_(sheet, 2, { nope: 1 }), /Unknown column/);
});

test("slow requests are logged with their action name", () => {
  const ctx = loadBackend();
  const lines = [];
  ctx.console = { log: (m) => lines.push(m) };
  ctx.logSlow_("events.flat.set", Date.now() - 5000, "ok");
  ctx.logSlow_("events.list", Date.now() - 100, "ok");
  assert.equal(lines.length, 1);
  assert.match(lines[0], /events.flat.set/);
});
