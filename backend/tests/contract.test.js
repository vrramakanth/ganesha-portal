// The website and the backend are released separately, so these tests keep them
// in step: every action the website calls must exist in the backend.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadBackend } = require("./helpers/load");

const FRONTEND = path.join(__dirname, "..", "..", "frontend");
const ctx = loadBackend();

test("every action the website calls exists in the backend", async () => {
  const { extractActions } = await import(path.join(FRONTEND, "scripts", "gen-required-actions.mjs"));
  const wanted = extractActions(fs.readFileSync(path.join(FRONTEND, "src", "lib", "api.ts"), "utf8"));
  assert.ok(wanted.length > 100, "found too few actions; the extractor may be broken");
  const have = new Set(Object.keys(ctx.read("ROUTES")));
  assert.deepEqual(wanted.filter((a) => !have.has(a)), []);
});

test("requiredActions.json is up to date (run: npm run gen:actions in frontend)", async () => {
  const { extractActions } = await import(path.join(FRONTEND, "scripts", "gen-required-actions.mjs"));
  const fresh = extractActions(fs.readFileSync(path.join(FRONTEND, "src", "lib", "api.ts"), "utf8"));
  const saved = JSON.parse(fs.readFileSync(path.join(FRONTEND, "src", "lib", "requiredActions.json"), "utf8"));
  assert.deepEqual(saved, fresh);
});
