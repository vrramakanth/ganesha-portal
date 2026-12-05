const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { loadBackend, BACKEND_DIR } = require("./helpers/load");

const ctx = loadBackend();

test("every backend file loads together without errors", () => {
  assert.ok(Object.keys(ctx.read("ROUTES")).length > 100);
});

test("every route's handler function exists", () => {
  const code = fs.readFileSync(path.join(BACKEND_DIR, "Code.js"), "utf8");
  const referenced = new Set([...code.matchAll(/=>\s*([A-Za-z_][A-Za-z0-9_]*)\(/g)].map((m) => m[1]));
  const missing = [...referenced].filter((name) => ctx.read(`typeof ${name}`) !== "function");
  assert.deepEqual(missing, []);
});

test("every route has a handler and a valid auth flag", () => {
  const routes = ctx.read("ROUTES");
  for (const [action, route] of Object.entries(routes)) {
    assert.equal(typeof route.handler, "function", `${action} has no handler`);
    assert.ok(route.auth === undefined || typeof route.auth === "boolean", `${action} has a bad auth flag`);
  }
});

test("signed-in only routes are marked auth: true", () => {
  const routes = ctx.read("ROUTES");
  for (const [action, route] of Object.entries(routes)) {
    if (action.startsWith("volunteer.")) assert.equal(route.auth, true, `${action} must require sign-in`);
  }
});

test("system.version is public and reports a version", () => {
  const route = ctx.read("ROUTES")["system.version"];
  assert.ok(route.auth !== true);
  assert.equal(typeof route.handler().version, "string");
  assert.ok(route.auth !== true);
});

test("volunteer.system.health requires sign-in and lists every action, sorted", () => {
  const routes = ctx.read("ROUTES");
  const route = routes["volunteer.system.health"];
  assert.equal(route.auth, true);
  const health = route.handler();
  assert.deepEqual([...health.actions], Object.keys(routes).sort());
  assert.ok(health.actions.includes("volunteer.system.health"));
});
