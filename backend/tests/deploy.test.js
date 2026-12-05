const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const load = () => import("../scripts/deploy-backend.mjs");

test("only Apps Script files are deployed, never tests or scripts", async () => {
  const { deployableFiles } = await load();
  const files = deployableFiles(path.join(__dirname, ".."));
  assert.ok(files.includes("Code.js") && files.includes("Version.js") && files.includes("appsscript.json"));
  assert.ok(!files.some((f) => /test|deploy|package/.test(f)));
});

test("stamping replaces the marker and refuses a file without it", async () => {
  const { stampVersion } = await load();
  assert.match(stampVersion('const BACKEND_VERSION = "unstamped";', "abc1234"), /"abc1234"/);
  assert.throws(() => stampVersion("const x = 1;", "abc"), /no "unstamped" marker/);
});

test("the committed Version.js is unstamped (stamping only happens in CI)", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "Version.js"), "utf8");
  assert.ok(src.includes('"unstamped"'));
});

test("tenant list is validated", async () => {
  const { validateTenants } = await load();
  const good = { name: "A", scriptId: "s", deploymentId: "d", execUrl: "https://script.google.com/macros/s/AKfy/exec" };
  assert.equal(validateTenants([good]).length, 1);
  assert.throws(() => validateTenants([{ ...good, execUrl: "https://example.com" }]), /execUrl/);
  assert.throws(() => validateTenants([{ name: "A" }]), /missing/);
  assert.equal(validateTenants(JSON.parse(fs.readFileSync(path.join(__dirname, "..", "tenants.json"), "utf8"))).length >= 0, true);
});

test("a tenant folder is stamped, contains the tenant's script id and no tests", async () => {
  const { buildTenantFolder } = await load();
  const dir = buildTenantFolder({ scriptId: "SCRIPT123" }, "v9");
  try {
    assert.match(fs.readFileSync(path.join(dir, "Version.js"), "utf8"), /"v9"/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(dir, ".clasp.json"), "utf8")).scriptId, "SCRIPT123");
    assert.ok(!fs.existsSync(path.join(dir, "tests")));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
