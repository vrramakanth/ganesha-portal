/** Generic helpers for treating a Sheet's header row as an object schema. */

/** SpreadsheetApp.openById() cost scales with the whole file's size, not
 *  just the sheet being read (see the identical note on getConfigRows_ in
 *  Config.js) — and most handlers call getSheet() several times per
 *  request (once per sheet touched, sometimes the same sheet twice).
 *  Memoized per script execution: each Web App request is one fresh,
 *  single-threaded execution with no state shared across requests, so
 *  this only ever avoids redundant opens within a single request, never
 *  serves a stale handle across requests. */
let cachedSpreadsheet_ = null;
function getSpreadsheet() {
  if (!cachedSpreadsheet_) {
    cachedSpreadsheet_ = SpreadsheetApp.openById(getSpreadsheetId());
  }
  return cachedSpreadsheet_;
}

/** Sheet objects, memoized for the same reason as the spreadsheet above
 *  (one execution = one request) — and so the header cache below can key
 *  on the object. */
const sheetObjects_ = {};
function getSheet(name) {
  if (!sheetObjects_[name]) {
    const sheet = getSpreadsheet().getSheetByName(name);
    if (!sheet) throw new ApiError(`Sheet not found: ${name}`, 500);
    sheetObjects_[name] = sheet;
  }
  return sheetObjects_[name];
}

/** Header rows, read once per sheet per execution. getHeaders() is called
 *  by almost every helper below (a single approve action used to read the
 *  same header row six times), and each read is a separate Sheets call.
 *  Anything that changes a header row must call resetHeaderCache_(). */
const headerCache_ = new Map();
function resetHeaderCache_(sheet) {
  headerCache_.delete(sheet);
}

/** Dashboard results are cached for a short time (Reports.js); a write to
 *  anything the dashboard shows drops them (see dashboardInputs_) so totals
 *  never trail an action this same app just performed. */
const DASHBOARD_CACHE_KEYS = ["dashboard_v1_0", "dashboard_v1_1"];
/** What the dashboard is built from: for each sheet, the columns it reads
 *  (null = treat any change as relevant). A write only drops the cached
 *  dashboard when it touches one of these. Dropping it on every write (an RSVP,
 *  a sign-up, a feedback note...) meant that during busy sign-ups the next
 *  organiser to open the dashboard always rebuilt it from scratch, reading tens
 *  of thousands of cells. Called with no sheet it drops it regardless (config
 *  changes and other writes that might matter). */
function dashboardInputs_() {
  return {
    [SHEETS.TRANSACTIONS]: ["status", "amount"],
    [SHEETS.ENTITLEMENTS]: ["status", "allocated_quantity", "redeemed_quantity"],
    [SHEETS.VOLUNTEERS]: ["status"],
    [SHEETS.EVENTS]: ["registration_deadline"],
    [SHEETS.EXPENSES]: null,
    [SHEETS.FUTURE_COSTS]: null,
    [SHEETS.CONFIGURATION]: null,
  };
}

/** The sheet's name without asking Google when we opened it ourselves. */
function sheetNameOf_(sheet) {
  const known = Object.keys(sheetObjects_).find((name) => sheetObjects_[name] === sheet);
  return known || sheet.getName();
}

/** `changedColumns` is the list of columns a write changed; omit it for a
 *  write that adds or removes a whole row. */
function afterWrite_(sheet, changedColumns) {
  invalidateDashboardCache_(sheet, changedColumns);
  invalidateSheetRowsCache_(sheet);
}

function invalidateDashboardCache_(sheet, changedColumns) {
  if (sheet) {
    const inputs = dashboardInputs_();
    const name = sheetNameOf_(sheet);
    if (!(name in inputs)) return;
    const columns = inputs[name];
    if (changedColumns && columns && !changedColumns.some((c) => columns.indexOf(c) !== -1)) return;
  }
  CacheService.getScriptCache().removeAll(DASHBOARD_CACHE_KEYS);
}

function getHeaders(sheet) {
  if (headerCache_.has(sheet)) return headerCache_.get(sheet).slice();
  const lastCol = sheet.getLastColumn();
  if (lastCol === 0) return [];
  const headers = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  headerCache_.set(sheet, headers);
  return headers.slice();
}

/** Reads every data row into an array of { header: value } objects. */
function rowsToObjects(sheet) {
  const headers = getHeaders(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const values = sheet.getRange(2, 1, lastRow - 1, headers.length).getValues();
  return values.map((row) => {
    const obj = {};
    headers.forEach((h, i) => (obj[h] = row[i]));
    return obj;
  });
}

/** Whole-sheet row lists that organisers open (every registration, every
 *  payment) are expensive to read: tens of thousands of cells. They are kept in
 *  the script cache and dropped by every write made through the helpers above,
 *  so a list never trails something this app just did. A value in the cache can
 *  only hold 100 KB, so the rows are stored in pieces. A change typed straight
 *  into the Sheet by hand shows up within the TTL. */
const SHEET_ROWS_CACHE_SECONDS = 120;

/** While the cache warmer (Code.js, warmCaches) is running it refreshes the
 *  shared caches every few minutes, so they can safely be kept longer: a
 *  visitor then never meets an empty one. If the warmer stops, its marker
 *  expires and every cache goes back to its own shorter time, so nothing can
 *  stay stale for long. */
const WARMER_ALIVE_KEY = "warmer_alive";
const WARMED_CACHE_SECONDS = 900;
function cacheTtl_(baseSeconds) {
  try {
    return CacheService.getScriptCache().get(WARMER_ALIVE_KEY) ? Math.max(baseSeconds, WARMED_CACHE_SECONDS) : baseSeconds;
  } catch (e) {
    return baseSeconds;
  }
}
const CACHE_PIECE_CHARS = 90000;
function cachedRowSheets_() {
  return [SHEETS.EVENT_REGISTRATIONS, SHEETS.TRANSACTIONS];
}
function sheetRowsKey_(name) {
  return "rows_" + String(name).replace(/\W+/g, "_");
}

function invalidateSheetRowsCache_(sheet) {
  if (!sheet) return;
  const name = sheetNameOf_(sheet);
  if (cachedRowSheets_().indexOf(name) === -1) return;
  CacheService.getScriptCache().remove(sheetRowsKey_(name)); // the pieces expire on their own
}

/** `readRows` is only called when the cache has nothing: a cached list does not
 *  even open the spreadsheet. */
function cachedSheetRows_(name, readRows) {
  const cache = CacheService.getScriptCache();
  const key = sheetRowsKey_(name);
  const meta = cache.get(key); // "<token>:<number of pieces>"
  if (meta) {
    const [token, count] = meta.split(":");
    const keys = [];
    for (let i = 0; i < Number(count); i++) keys.push(`${key}_${token}_${i}`);
    const pieces = cache.getAll(keys);
    if (keys.every((k) => typeof pieces[k] === "string")) {
      try {
        return JSON.parse(keys.map((k) => pieces[k]).join(""));
      } catch (e) {
        // fall through and read the sheet
      }
    }
  }
  const rows = readRows();
  try {
    const text = JSON.stringify(rows);
    const token = Utilities.getUuid().slice(0, 8);
    const stored = {};
    let count = 0;
    for (let at = 0; at < text.length; at += CACHE_PIECE_CHARS) stored[`${key}_${token}_${count++}`] = text.slice(at, at + CACHE_PIECE_CHARS);
    cache.putAll(stored, SHEET_ROWS_CACHE_SECONDS);
    cache.put(key, `${token}:${count}`, SHEET_ROWS_CACHE_SECONDS); // last, so a reader never sees half a list
  } catch (e) {
    // a failed cache write must never fail the request
  }
  return rows;
}

/** Like rowsToObjects, but reads only the named columns, one read each. A wide
 *  sheet read whole (Transactions has 22 columns) costs far more than the two or
 *  three columns a total actually needs. A column the sheet doesn't have comes
 *  back undefined, as it would from rowsToObjects. */
function rowsToObjectsCols_(sheet, columnNames) {
  const headers = getHeaders(sheet);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const columns = columnNames.map((name) => {
    const at = headers.indexOf(name);
    return at === -1 ? null : sheet.getRange(2, at + 1, lastRow - 1, 1).getValues();
  });
  const rows = [];
  for (let r = 0; r < lastRow - 1; r++) {
    const obj = {};
    columnNames.forEach((name, k) => (obj[name] = columns[k] ? columns[k][r][0] : undefined));
    rows.push(obj);
  }
  return rows;
}

/** Appends a row, writing each header's matching key (blank if absent). */
function appendObject(sheet, obj) {
  const headers = getHeaders(sheet);
  const row = headers.map((h) => (obj[h] !== undefined ? obj[h] : ""));
  sheet.appendRow(row);
  afterWrite_(sheet);
  return obj;
}

/** 1-based sheet row index (not array index) of the row whose column
 *  `idColumn` equals `idValue`, or -1 if not found. */
function findRowIndexById(sheet, idColumn, idValue) {
  const headers = getHeaders(sheet);
  const col = headers.indexOf(idColumn);
  if (col === -1) throw new ApiError(`Unknown column: ${idColumn}`, 500);
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return -1;
  const values = sheet.getRange(2, col + 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0]) === String(idValue)) return i + 2;
  }
  return -1;
}

function getRowObject(sheet, rowIndex) {
  const headers = getHeaders(sheet);
  const values = sheet.getRange(rowIndex, 1, 1, headers.length).getValues()[0];
  const obj = {};
  headers.forEach((h, i) => (obj[h] = values[i]));
  return obj;
}

/** Adds a header column if it doesn't already exist — lets a handler
 *  introduce a new field on a sheet that was already created and
 *  populated, without needing setupSheets() re-run (which only fills in
 *  headers for brand-new sheets). */
function ensureColumn(sheet, columnName) {
  const headers = getHeaders(sheet);
  if (headers.includes(columnName)) return;
  sheet.getRange(1, headers.length + 1).setValue(columnName);
  resetHeaderCache_(sheet);
}

/** Updates only the given fields (by header name) on a specific row. */
function updateRowFields(sheet, rowIndex, fields) {
  const headers = getHeaders(sheet);
  Object.keys(fields).forEach((key) => {
    const col = headers.indexOf(key);
    if (col === -1) throw new ApiError(`Unknown column: ${key}`, 500);
    sheet.getRange(rowIndex, col + 1).setValue(fields[key]);
  });
  afterWrite_(sheet, Object.keys(fields));
}

/** Same result as updateRowFields for a row that holds only plain values (no
 *  formulas), in two Sheets calls however many fields change: one read of the
 *  row and one write. updateRowFields makes one call per field, which adds up
 *  on a slow spreadsheet. */
function setRowFields_(sheet, rowIndex, fields) {
  const headers = getHeaders(sheet);
  const range = sheet.getRange(rowIndex, 1, 1, headers.length);
  const values = range.getValues()[0];
  Object.keys(fields).forEach((key) => {
    const col = headers.indexOf(key);
    if (col === -1) throw new ApiError(`Unknown column: ${key}`, 500);
    values[col] = fields[key];
  });
  range.setValues([values]);
  afterWrite_(sheet, Object.keys(fields));
}

/** Runs fn holding the script-wide lock — use around read-modify-write
 *  sequences (id generation, entitlement redemption) that must not race
 *  across concurrent requests. */
function withLock(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}
