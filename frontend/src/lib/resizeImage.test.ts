import test from "node:test";
import assert from "node:assert/strict";
import { scaledSize } from "./resizeImage.ts";

test("a wide picture is scaled down to the limit, keeping its shape", () => {
  assert.deepEqual(scaledSize(4000, 3000, 1400), { width: 1400, height: 1050 });
  assert.deepEqual(scaledSize(2800, 1400, 1400), { width: 1400, height: 700 });
});

test("a picture within the limit is left the size it is", () => {
  assert.deepEqual(scaledSize(974, 1024, 1400), { width: 974, height: 1024 });
  assert.deepEqual(scaledSize(1400, 900, 1400), { width: 1400, height: 900 });
});
