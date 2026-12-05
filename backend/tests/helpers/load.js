// Loads every backend file into one VM context, the way Apps Script shares one
// global scope across files, with the Google services stubbed. Tests call
// backend functions through the returned context.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const BACKEND_DIR = path.join(__dirname, "..", "..");

function backendFiles() {
  return fs
    .readdirSync(BACKEND_DIR)
    .filter((f) => f.endsWith(".js"))
    .sort();
}

class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
    this.code = status;
  }
}

/** `overrides` replace backend functions after loading (e.g. sheet access), so
 *  a test can run real business logic against an in-memory sheet. */
function loadBackend(overrides = {}) {
  const noop = () => {};
  const ctx = {
    console,
    Utilities: { getUuid: () => "00000000-0000-0000-0000-000000000000", formatDate: () => "1 Jan 2026", computeHmacSha256Signature: () => [] },
    CacheService: { getScriptCache: () => ({ get: () => null, put: noop, remove: noop }) },
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => null, setProperty: noop }) },
    LockService: { getScriptLock: () => ({ waitLock: noop, releaseLock: noop }) },
    SpreadsheetApp: {},
    DriveApp: {},
    UrlFetchApp: { fetch: () => ({ getContentText: () => "{}", getResponseCode: () => 200 }) },
    ContentService: { createTextOutput: (t) => ({ setMimeType: () => ({ text: t }) }), MimeType: { JSON: "json" } },
    Logger: { log: noop },
  };
  vm.createContext(ctx);
  for (const file of backendFiles()) {
    vm.runInContext(fs.readFileSync(path.join(BACKEND_DIR, file), "utf8"), ctx, { filename: file });
  }
  Object.assign(ctx, overrides);
  // Top-level `const`s (like ROUTES) are not properties of the context, so
  // tests read them through this.
  ctx.read = (expression) => vm.runInContext(expression, ctx);
  return ctx;
}

module.exports = { loadBackend, backendFiles, BACKEND_DIR, ApiError };
