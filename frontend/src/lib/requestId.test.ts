import test from "node:test";
import assert from "node:assert/strict";
import { contentRequestId, newRequestId } from "./requestId.ts";

const valid = /^[A-Za-z0-9-]{8,64}$/;

test("ids are valid and different each time", () => {
  const a = newRequestId();
  assert.match(a, valid);
  assert.notEqual(a, newRequestId());
});

test("the same details give the same id; any change gives a new one", () => {
  const form = { eventId: "E1", name: "Riya", mobile: "9876543210", comments: "Dance" };
  assert.equal(contentRequestId(form), contentRequestId({ ...form }));
  assert.match(contentRequestId(form), valid);
  assert.notEqual(contentRequestId(form), contentRequestId({ ...form, name: "Riyaa" }));
  assert.notEqual(contentRequestId(form), contentRequestId({ ...form, mobile: "9876543211" }));
});

test("ids stay within the length the server accepts, even for long content", () => {
  assert.match(contentRequestId({ x: "y".repeat(100_000) }), valid);
});
