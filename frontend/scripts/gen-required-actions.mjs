// Lists every backend action the website calls (the first argument of apiGet /
// apiPost in src/lib/api.ts) into src/lib/requiredActions.json. The Admin
// "System status" page compares that list with what the live backend reports,
// and a test checks the backend defines all of them. Runs before every build
// so the list is never stale; run `npm run gen:actions` to refresh by hand.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export function extractActions(source) {
  const found = new Set();
  const call = /\bapi(?:Get|Post)\b\s*(?:<[\s\S]*?>)?\s*\(\s*["'`]([A-Za-z][A-Za-z0-9.]*)["'`]/g;
  let m;
  while ((m = call.exec(source))) found.add(m[1]);
  return [...found].sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const actions = extractActions(readFileSync(join(root, "src/lib/api.ts"), "utf8"));
  writeFileSync(join(root, "src/lib/requiredActions.json"), JSON.stringify(actions, null, 2) + "\n");
  console.log(`requiredActions.json: ${actions.length} actions`);
}
