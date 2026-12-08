import test from "node:test";
import assert from "node:assert/strict";
import { kidsCsv } from "./kidsCsv.ts";

const rows = [
  { block: "A", flat_number: "101", mobile: "9876543210", children: [{ name: 'Aarav "AJ"', age: 7, gender: "Boy" as const }, { name: "Mia", age: 4, gender: "Girl" as const }] },
  { block: "F", flat_number: "005", mobile: "9123456780", children: [{ name: "=HYPERLINK(1)", age: 9, gender: "Other" as const }] },
];

test("one row per child with flat and mobile", () => {
  const lines = kidsCsv(rows).replace("﻿", "").split("\r\n");
  assert.equal(lines.length, 4);
  assert.match(lines[0], /"Child name","Age","Gender","Block","Flat","Mobile"/);
  assert.equal(lines[2], '"2","Mia","4","Girl","A","101","9876543210","",""');
});

test("quotes are escaped and formulas are neutralised", () => {
  const csv = kidsCsv(rows);
  assert.ok(csv.includes('"Aarav ""AJ"""'));
  assert.ok(csv.includes(`"'=HYPERLINK(1)"`));
  assert.ok(csv.startsWith("﻿"));
});

test("no children gives just the header", () => {
  assert.equal(kidsCsv([]).replace("﻿", "").split("\r\n").length, 1);
});
