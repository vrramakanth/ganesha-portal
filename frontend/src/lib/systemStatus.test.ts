import test from "node:test";
import assert from "node:assert/strict";
import { backendState, missingActions, describeVersion } from "./systemStatus.ts";

test("missingActions lists what the backend lacks", () => {
  assert.deepEqual(missingActions(["a", "b", "c"], ["a", "c", "z"]), ["b"]);
});

test("backendState: ok, behind, and very old", () => {
  assert.equal(backendState(["a"], { version: "abc", actions: ["a"] }).kind, "ok");
  const behind = backendState(["a", "b"], { version: "abc", actions: ["a"] });
  assert.equal(behind.kind, "behind");
  assert.deepEqual((behind as { missing: string[] }).missing, ["b"]);
  assert.equal(backendState(["a"], null).kind, "very-old");
});

test("describeVersion explains an unstamped backend", () => {
  assert.match(describeVersion("unstamped"), /by hand/);
  assert.equal(describeVersion("abc1234"), "abc1234");
});
