import type { FlatKidsRow } from "./types";

/** A cell that starts with = + - or @ would be run as a formula when opened in
 *  Excel, and residents type these names, so such a cell is made plain text. */
function cell(value: string | number): string {
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

/** One row per child for the organisers: who, how old, which flat and the
 *  number to call, plus empty columns to tick off on the day. Starts with a
 *  byte-order mark so Excel reads the text correctly. */
export function kidsCsv(rows: FlatKidsRow[]): string {
  const header = ["No.", "Child name", "Age", "Gender", "Block", "Flat", "Mobile", "Chit picked", "Gift received"];
  const lines = [header.map(cell).join(",")];
  let n = 0;
  for (const flat of rows) {
    for (const child of flat.children) {
      n += 1;
      lines.push(
        [n, child.name, child.age, child.gender, flat.block, flat.flat_number, flat.mobile, "", ""].map(cell).join(",")
      );
    }
  }
  return "﻿" + lines.join("\r\n");
}
