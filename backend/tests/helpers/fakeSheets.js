// An in-memory Google Sheet with the real sheet names and headers, filled with
// a realistic amount of data, that counts every call the backend makes to
// Google. Each call costs real time on Apps Script (a spreadsheet open or a
// range read is typically a few hundred milliseconds), so the number of calls
// per request is the thing to keep small, and it can be measured here without
// Google.
const { loadBackend } = require("./load");

const COST_MS = { openById: 700, getSheetByName: 60, read: 180, write: 220, append: 250, fetch: 450, cache: 25, lock: 40, meta: 30 };

function makeStats() {
  return { counts: { openById: 0, getSheetByName: 0, read: 0, write: 0, append: 0, fetch: 0, cache: 0, lock: 0, meta: 0 }, cellsRead: 0 };
}

function cost(stats) {
  let ms = 0;
  for (const [k, n] of Object.entries(stats.counts)) ms += n * COST_MS[k];
  return ms + Math.round(stats.cellsRead / 200); // very large reads take longer
}

function totalCalls(stats) {
  return Object.values(stats.counts).reduce((a, b) => a + b, 0);
}

/** `seed(name, headers)` returns the rows (arrays) for a sheet. */
function build({ seed, cacheWorks = true }) {
  const stats = makeStats();
  const ctx = loadBackend();
  const schemas = ctx.read("SHEET_SCHEMAS");
  const sheets = {};
  for (const [name, headers] of Object.entries(schemas)) {
    sheets[name] = { name, headers: [...headers], rows: (seed(name, headers) || []).map((r) => [...r]) };
  }

  function sheetApi(s) {
    const width = () => s.headers.length;
    const grid = () => [s.headers, ...s.rows];
    return {
      getName: () => s.name,
      getLastRow: () => (stats.counts.meta++, s.rows.length + 1),
      getLastColumn: () => (stats.counts.meta++, width()),
      setFrozenRows: () => {},
      getRange(r, c, nr = 1, nc = 1) {
        return {
          getValues() {
            stats.counts.read++;
            stats.cellsRead += nr * nc;
            const g = grid();
            return Array.from({ length: nr }, (_, i) => Array.from({ length: nc }, (_, j) => (g[r - 1 + i] ? g[r - 1 + i][c - 1 + j] ?? "" : "")));
          },
          setValue(v) {
            stats.counts.write++;
            if (r === 1) { s.headers[c - 1] = v; return; }
            while (s.rows.length < r - 1) s.rows.push(new Array(width()).fill(""));
            (s.rows[r - 2] ||= new Array(width()).fill(""))[c - 1] = v;
          },
          setValues(vs) {
            stats.counts.write++;
            vs.forEach((row, i) => row.forEach((v, j) => { (s.rows[r - 2 + i] ||= new Array(width()).fill(""))[c - 1 + j] = v; }));
          },
          setNumberFormat() { return this; },
        };
      },
      appendRow(row) { stats.counts.append++; s.rows.push(row); },
      deleteRow() { stats.counts.write++; },
    };
  }

  const ss = {
    getId: () => "fake-sheet-id",
    getUrl: () => "https://example.test/sheet",
    getSheetByName(name) { stats.counts.getSheetByName++; return sheets[name] ? sheetApi(sheets[name]) : null; },
    insertSheet(name) { sheets[name] = { name, headers: [], rows: [] }; return sheetApi(sheets[name]); },
    getSheets: () => Object.values(sheets).map(sheetApi),
  };

  const props = { SPREADSHEET_ID: "fake-sheet-id", GOOGLE_OAUTH_CLIENT_ID: "client-id", TEST_MODE: "false", SUPER_ADMIN_EMAILS: "super@example.com" };
  const cacheStore = new Map();
  ctx.Utilities = {
    ...ctx.Utilities,
    DigestAlgorithm: { SHA_256: "SHA_256" },
    Charset: { UTF_8: "UTF_8" },
    computeDigest: (_a, text) => Array.from(Buffer.from(String(text)).subarray(0, 8)),
    base64EncodeWebSafe: (bytes) => Buffer.from(bytes).toString("base64url"),
  };
  ctx.SpreadsheetApp = { openById: () => (stats.counts.openById++, ss), getActiveSpreadsheet: () => null };
  ctx.PropertiesService = { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => (props[k] = v) }) };
  // Like Google's: a value over 100 KB is refused, and each entry has a lifetime.
  const LIMIT = 100 * 1024;
  const ttls = new Map();
  const put = (k, v, ttl) => {
    if (String(v).length > LIMIT) throw new Error("Argument too large: value");
    stats.counts.cache++;
    if (cacheWorks) { cacheStore.set(k, String(v)); ttls.set(k, ttl); }
  };
  ctx.CacheService = {
    getScriptCache: () => ({
      get: (k) => (stats.counts.cache++, cacheWorks ? cacheStore.get(k) ?? null : null),
      getAll: (ks) => (stats.counts.cache++, Object.fromEntries(ks.filter((k) => cacheWorks && cacheStore.has(k)).map((k) => [k, cacheStore.get(k)]))),
      put,
      putAll: (obj, ttl) => { Object.values(obj).forEach((v) => { if (String(v).length > LIMIT) throw new Error("Argument too large: value"); }); stats.counts.cache++; if (cacheWorks) Object.entries(obj).forEach(([k, v]) => { cacheStore.set(k, String(v)); ttls.set(k, ttl); }); },
      remove: (k) => (stats.counts.cache++, cacheStore.delete(k)),
      removeAll: (ks) => (stats.counts.cache++, ks.forEach((k) => cacheStore.delete(k))),
    }),
  };
  ctx.LockService = { getScriptLock: () => ({ waitLock: () => stats.counts.lock++, releaseLock: () => {} }) };
  ctx.UrlFetchApp = {
    fetch: () => {
      stats.counts.fetch++;
      return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ aud: "client-id", email: "organiser@example.com", email_verified: "true", exp: String(Math.floor(Date.now() / 1000) + 3000) }) };
    },
  };
  ctx.ContentService = { createTextOutput: (t) => ({ setMimeType: () => ({ text: t }) }), MimeType: { JSON: "json" } };
  ctx.DriveApp = {};

  // Run one request the way the web app does, from a cold start (nothing
  // memoised) unless the test asks otherwise.
  function request(params) {
    const before = JSON.stringify(stats);
    const out = ctx.handleRequest({}, params);
    const reply = JSON.parse(out.text);
    return { reply, stats };
  }
  // Each web request is a fresh Apps Script execution: nothing is remembered
  // from the one before (opened spreadsheet, sheet handles, header rows).
  function resetExecution() {
    ctx.read("cachedSpreadsheet_ = null; for (const k in sheetObjects_) delete sheetObjects_[k]; headerCache_.clear(); configRowsMemo_ = null;");
  }
  // warm: the script cache already holds what an earlier request stored;
  // cold: it is empty (first request after it expired).
  function measure(params, { warm = false } = {}) {
    if (!warm) cacheStore.clear();
    resetExecution();
    stats.counts = makeStats().counts; stats.cellsRead = 0;
    const { reply } = request(params);
    const snapshot = { counts: { ...stats.counts }, cellsRead: stats.cellsRead };
    return { reply, calls: totalCalls(snapshot), estMs: cost(snapshot), ...snapshot };
  }
  return { ctx, sheets, stats, measure, request, resetExecution, cacheStore, ttls };
}

module.exports = { build, cost, totalCalls, COST_MS };

/** A believable festival: a few hundred flats, a season of events and sign-ups. */
function realisticSeed(name, headers) {
  const sizes = {
    Configuration: 45, Blocks: 17, Admins: 6, Events: 12, "Event Registrations": 1500, Transactions: 3000,
    Residents: 800, "Audit Log": 5000, "Flat Participation": 300, Expenses: 400, Announcements: 15,
    Entitlements: 600, "Redemption Log": 900, Volunteers: 120, "Volunteer Assignments": 200, Feedback: 60,
    "Community Dinner": 300, "Bhog Sponsors": 30, "Future Costs": 40, "Counter Sheet Scans": 20, Guests: 12, Bugs: 10,
  };
  const n = sizes[name] ?? 20;
  const rows = [];
  for (let i = 1; i <= n; i++) {
    rows.push(headers.map((h) => {
      if (name === "Configuration") return h === "key" ? `setting_${i}` : "value";
      if (name === "Blocks") return h === "block_id" ? `B${i}` : h === "block_name" ? "ABCDEFGHJKLMNPQRS"[i - 1] : "TRUE";
      if (name === "Admins") return h === "email" ? (i === 1 ? "organiser@example.com" : `admin${i}@example.com`) : h === "name" ? `Admin ${i}` : h === "permissions" ? "Operations,Events,Dinner,Finance,Content" : "TRUE";
      if (name === "Events") {
        if (h === "event_id") return `EVT-${i}`; if (h === "category") return i % 3 ? "General" : "Flat Opt-in"; if (h === "status") return "OPEN";
        if (h === "date") return "2026-12-20"; if (h === "name") return `Event ${i}`;
      }
      if (/(^|_)id$/.test(h)) return `${h}-${i}`;
      if (h === "block") return "A"; if (h === "flat_number") return String(100 + (i % 400));
      if (h === "mobile") return "9876543210"; if (/status/.test(h)) return "CONFIRMED";
      if (h === "event_id") return `EVT-${(i % 12) + 1}`; if (h === "participating") return "TRUE";
      if (/amount|fee|kids|count|total/.test(h)) return 100;
      return `${h} ${i}`;
    }));
  }
  return rows;
}
module.exports.realisticSeed = realisticSeed;
