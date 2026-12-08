import test from "node:test";
import assert from "node:assert/strict";
import { grade, median, reportText, summarise, timeCalls, verdict } from "./speedCheck.ts";

const r = (name: string, ms: number[], ok = true) => ({ name, samples: ms.map((m) => ({ ms: m, ok })) });

test("median and grades", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 3); // rounds 2.5
  assert.equal(grade(1500, true), "fast");
  assert.equal(grade(5000, true), "slow");
  assert.equal(grade(12000, true), "very-slow");
  assert.equal(grade(100, false), "failed");
});

test("summary counts failures and picks the slowest", () => {
  const s = summarise({ name: "x", samples: [{ ms: 1000, ok: true }, { ms: 9000, ok: false }, { ms: 2000, ok: true }] });
  assert.equal(s.failures, 1);
  assert.equal(s.worstMs, 9000);
  assert.equal(s.grade, "fast");
  assert.equal(summarise(r("y", [30000, 30000], false)).grade, "failed");
});

test("verdict tells normal, everything slow, partly slow, and down apart", () => {
  assert.match(verdict([r("a", [1000]), r("b", [2000])]), /normally/);
  assert.match(verdict([r("a", [9000]), r("b", [5000])]), /Everything is slow/);
  assert.match(verdict([r("a", [1000]), r("Dashboard", [9000])]), /Dashboard/);
  assert.match(verdict([r("a", [30000], false), r("b", [30000], false)]), /down or unreachable/);
});

test("timeCalls records each round and counts a thrown call as failed", async () => {
  let t = 0;
  const now = () => (t += 100);
  let n = 0;
  const res = await timeCalls("q", async () => { if (++n === 2) throw new Error("x"); }, 3, now);
  assert.deepEqual(res.samples.map((s) => s.ok), [true, false, true]);
  assert.equal(res.samples[0].ms, 100);
});

test("report text is plain and shareable", () => {
  const text = reportText([r("Events list", [1200, 1500, 1300])], new Date("2026-12-08T10:00:00Z"));
  assert.match(text, /Events list: typical 1.3s, slowest 1.5s/);
  assert.match(text, /answering normally/);
});
