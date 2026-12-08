import test from "node:test";
import assert from "node:assert/strict";
import { imageLoads } from "./imageCheck.ts";

test("an address that loads as a picture is accepted", async () => {
  assert.equal(await imageLoads("/images/a.jpg", async () => true), true);
});

test("an address that is a web page, or fails, is refused", async () => {
  assert.equal(await imageLoads("https://chatgpt.com/s/m_x", async () => false), false);
  assert.equal(await imageLoads("https://x.test/a.jpg", async () => { throw new Error("blocked"); }), false);
});

test("one that never answers is refused after the time limit", async () => {
  const never = () => new Promise<boolean>(() => {});
  const started = Date.now();
  assert.equal(await imageLoads("https://slow.test/a.jpg", never, 50), false);
  assert.ok(Date.now() - started < 1000);
});
