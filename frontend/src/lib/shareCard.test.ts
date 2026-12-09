import test from "node:test";
import assert from "node:assert/strict";
import { fitLayout } from "./shareCard.ts";

const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.5, `${a} vs ${b}`);

test("a tall poster is shown whole in the middle, over a background that fills the card", () => {
  const l = fitLayout(1169, 1280); // the Secret Santa poster
  assert.ok(l.foreground);
  const f = l.foreground!;
  close(f.h, 630); // as tall as the card
  close(f.w, (1169 * 630) / 1280);
  close(f.x, (1200 - f.w) / 2);
  close(f.y, 0);
  // the background covers every edge of the card
  assert.ok(l.background.x <= 0 && l.background.y <= 0);
  assert.ok(l.background.x + l.background.w >= 1200 && l.background.y + l.background.h >= 630);
});

test("a picture already about card-shaped just fills the card", () => {
  for (const [w, h] of [[1200, 630], [1920, 1000], [2400, 1260], [1600, 900]]) {
    const l = fitLayout(w, h);
    assert.equal(l.foreground, null, `${w}x${h}`);
    assert.ok(l.background.x <= 0.5 && l.background.y <= 0.5);
    assert.ok(l.background.x + l.background.w >= 1199.5 && l.background.y + l.background.h >= 629.5);
  }
});

test("a very wide banner and a square picture are shown whole, not cropped", () => {
  const wide = fitLayout(3000, 600);
  assert.ok(wide.foreground);
  close(wide.foreground!.w, 1200);
  assert.ok(wide.foreground!.h < 630);
  const square = fitLayout(1000, 1000);
  assert.ok(square.foreground);
  close(square.foreground!.h, 630);
  close(square.foreground!.w, 630);
});

test("a small picture is scaled up and still centred", () => {
  const l = fitLayout(300, 400);
  assert.ok(l.foreground);
  close(l.foreground!.h, 630);
  close(l.foreground!.x + l.foreground!.w / 2, 600);
});
