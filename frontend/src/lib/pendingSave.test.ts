import test from "node:test";
import assert from "node:assert/strict";
import { clearPending, isRetryable, loadPending, storePending } from "./pendingSave.ts";

function fakeStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
}

test("a pending answer is stored, read back and cleared", () => {
  const s = fakeStore();
  assert.equal(loadPending("flat", "E1", s), null);
  storePending("flat", "E1", { block: "A", flat: "101" }, s, 123);
  assert.deepEqual(loadPending("flat", "E1", s), { payload: { block: "A", flat: "101" }, savedAt: 123 });
  assert.equal(loadPending("flat", "E2", s), null); // other events are separate
  clearPending("flat", "E1", s);
  assert.equal(loadPending("flat", "E1", s), null);
});

test("garbage in storage and blocked storage are tolerated", () => {
  const s = fakeStore();
  s.setItem("gw_pending_flat_E1", "{not json");
  assert.equal(loadPending("flat", "E1", s), null);
  assert.equal(loadPending("flat", "E1", null), null);
  assert.doesNotThrow(() => storePending("flat", "E1", {}, null));
  const broken = { getItem: () => { throw new Error("x"); }, setItem: () => { throw new Error("x"); }, removeItem: () => { throw new Error("x"); } };
  assert.doesNotThrow(() => storePending("flat", "E1", {}, broken));
  assert.equal(loadPending("flat", "E1", broken), null);
  assert.doesNotThrow(() => clearPending("flat", "E1", broken));
});

test("only timeouts, server errors and no connection are retried", () => {
  assert.equal(isRetryable(null), true);
  assert.equal(isRetryable(504), true);
  assert.equal(isRetryable(502), true);
  assert.equal(isRetryable(500), true);
  assert.equal(isRetryable(400), false);
  assert.equal(isRetryable(409), false);
  assert.equal(isRetryable(401), false);
});
