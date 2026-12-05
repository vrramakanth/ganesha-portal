#!/usr/bin/env node
// Deploys the backend to every festival listed in backend/tenants.json.
//
//   node scripts/deploy-backend.mjs            deploy for real (needs clasp login)
//   node scripts/deploy-backend.mjs --dry-run  build and stamp the files, touch nothing on Google
//
// For each tenant: copy only the Apps Script files to a temp folder, stamp the
// version, push with clasp, publish a new version on the SAME web app
// deployment (so the /exec URL never changes), then check the live URL reports
// the stamp.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const backendDir = path.resolve(here, "..");
const dryRun = process.argv.includes("--dry-run");

/** Only the files Apps Script should receive: top-level .js plus the manifest. */
export function deployableFiles(dir) {
  return fs.readdirSync(dir).filter((f) => f.endsWith(".js") || f === "appsscript.json");
}

export function stampVersion(source, version) {
  if (!source.includes('"unstamped"')) throw new Error('Version.js has no "unstamped" marker to replace');
  return source.replace('"unstamped"', JSON.stringify(version));
}

export function currentVersion() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  return execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { cwd: backendDir }).toString().trim();
}

export function validateTenants(list) {
  if (!Array.isArray(list)) throw new Error("tenants.json must be a list");
  list.forEach((t, i) => {
    for (const k of ["name", "scriptId", "deploymentId", "execUrl"]) {
      if (!t[k] || typeof t[k] !== "string") throw new Error(`tenant ${i + 1} is missing "${k}"`);
    }
    if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec$/.test(t.execUrl)) {
      throw new Error(`${t.name}: execUrl must look like https://script.google.com/macros/s/.../exec`);
    }
  });
  return list;
}

export function buildTenantFolder(tenant, version) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), "deploy-"));
  for (const f of deployableFiles(backendDir)) {
    let body = fs.readFileSync(path.join(backendDir, f), "utf8");
    if (f === "Version.js") body = stampVersion(body, version);
    fs.writeFileSync(path.join(out, f), body);
  }
  fs.writeFileSync(path.join(out, ".clasp.json"), JSON.stringify({ scriptId: tenant.scriptId, rootDir: "" }, null, 2));
  return out;
}

async function liveVersion(execUrl) {
  const res = await fetch(`${execUrl}?action=system.version`, { redirect: "follow" });
  const json = await res.json();
  return json?.data?.version ?? null;
}

async function verify(tenant, version) {
  let seen = null;
  for (let attempt = 1; attempt <= 6; attempt++) {
    try {
      seen = await liveVersion(tenant.execUrl);
      if (seen === version) return;
    } catch (e) {
      seen = `error: ${e.message}`;
    }
    await new Promise((r) => setTimeout(r, 5000));
  }
  throw new Error(`live site reports ${seen}, expected ${version}`);
}

async function main() {
  const tenants = validateTenants(JSON.parse(fs.readFileSync(path.join(backendDir, "tenants.json"), "utf8")));
  if (tenants.length === 0) {
    console.log("tenants.json is empty: nothing to deploy. See backend/RELEASING.md to add a festival.");
    return;
  }
  const version = currentVersion();
  const auth = process.env.CLASP_AUTH_FILE; // path to a clasp credentials file
  if (!dryRun && !auth) throw new Error("Set CLASP_AUTH_FILE (see backend/RELEASING.md)");

  const results = [];
  for (const tenant of tenants) {
    const folder = buildTenantFolder(tenant, version);
    try {
      if (dryRun) {
        const stamped = fs.readFileSync(path.join(folder, "Version.js"), "utf8");
        if (!stamped.includes(JSON.stringify(version))) throw new Error("stamp missing");
        console.log(`[dry run] ${tenant.name}: would push ${deployableFiles(folder).length} files as ${version}`);
        results.push({ name: tenant.name, ok: true });
        continue;
      }
      const clasp = (...args) =>
        execFileSync("npx", ["clasp", ...args, "--auth", auth, "--project", folder], { cwd: backendDir, stdio: "inherit" });
      clasp("push", "-f");
      clasp("deploy", "-i", tenant.deploymentId, "-d", version);
      await verify(tenant, version);
      console.log(`${tenant.name}: live at ${version}`);
      results.push({ name: tenant.name, ok: true });
    } catch (e) {
      console.error(`${tenant.name}: FAILED: ${e.message}`);
      results.push({ name: tenant.name, ok: false, error: e.message });
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  }
  console.log("\nSummary");
  for (const r of results) console.log(`  ${r.ok ? "ok    " : "FAILED"} ${r.name}${r.error ? ": " + r.error : ""}`);
  if (results.some((r) => !r.ok)) process.exit(1);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
