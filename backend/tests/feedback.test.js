const test = require("node:test");
const assert = require("node:assert/strict");
const { loadBackend } = require("./helpers/load");

const row = (over) => ({
  feedback_id: "F1",
  message: "Lovely evening",
  reporter_name: "Asha",
  reporter_mobile: "9876543210",
  page_url: "https://example.org/some/page",
  status: "PUBLISHED",
  reviewed_by: "volunteer@example.org",
  reviewed_at: "2026-09-20T10:00:00.000Z",
  created_at: "2026-09-19T10:00:00.000Z",
  updated_at: "2026-09-20T10:00:00.000Z",
  ...over,
});

function backendWith(rows) {
  const ctx = loadBackend();
  Object.assign(ctx, { getFeedbackSheet: () => ({}), rowsToObjects: () => rows.map((r) => ({ ...r })) });
  return ctx;
}

test("public feedback never includes the mobile number, page address or reviewer", () => {
  const ctx = backendWith([row({})]);
  const out = ctx.listPublishedFeedback();
  assert.equal(out.length, 1);
  assert.deepEqual(Object.keys(out[0]).sort(), ["created_at", "feedback_id", "message", "reporter_name", "reviewed_at"]);
  const text = JSON.stringify(out);
  assert.ok(!text.includes("9876543210"));
  assert.ok(!text.includes("reporter_mobile"));
  assert.ok(!text.includes("volunteer@example.org"));
  assert.ok(!text.includes("example.org/some/page"));
});

test("only published feedback is public, newest first", () => {
  const ctx = backendWith([
    row({ feedback_id: "OLD", reviewed_at: "2026-09-01T00:00:00.000Z" }),
    row({ feedback_id: "NEW", reviewed_at: "2026-09-25T00:00:00.000Z" }),
    row({ feedback_id: "PENDING", status: "PENDING" }),
    row({ feedback_id: "DECLINED", status: "DECLINED" }),
  ]);
  assert.deepEqual(ctx.listPublishedFeedback().map((f) => f.feedback_id), ["NEW", "OLD"]);
});

test("the volunteer list still has everything, including the mobile number for replies", () => {
  const ctx = backendWith([row({})]);
  ctx.requirePermission = () => {};
  const out = ctx.listFeedback({ email: "v@example.org" });
  assert.equal(out[0].reporter_mobile, "9876543210");
});
