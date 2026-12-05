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
