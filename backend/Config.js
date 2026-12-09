/**
 * Sheet names and config/property accessors.
 * Set RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and GOOGLE_OAUTH_CLIENT_ID via
 * Project Settings > Script Properties. SPREADSHEET_ID is optional — if
 * this script is bound to a Sheet (created via clasp create --type sheets,
 * or Extensions > Apps Script from within a Sheet), it's resolved
 * automatically.
 */

const SHEETS = {
  TRANSACTIONS: "Transactions",
  BLOCKS: "Blocks",
  RESIDENTS: "Residents",
  EVENTS: "Events",
  EVENT_REGISTRATIONS: "Event Registrations",
  ENTITLEMENTS: "Entitlements",
  REDEMPTION_LOG: "Redemption Log",
  VOLUNTEERS: "Volunteers",
  VOLUNTEER_ASSIGNMENTS: "Volunteer Assignments",
  EXPENSES: "Expenses",
  ANNOUNCEMENTS: "Announcements",
  CONFIGURATION: "Configuration",
  ADMINS: "Admins",
  AUDIT_LOG: "Audit Log",
  BUGS: "Bugs",
  FEEDBACK: "Feedback",
  FLAT_PARTICIPATION: "Flat Participation",
  COMMUNITY_DINNER: "Community Dinner",
  BHOG_SPONSORS: "Bhog Sponsors",
  FUTURE_COSTS: "Future Costs",
  COUNTER_SHEET_SCANS: "Counter Sheet Scans",
  GUESTS: "Guests",
};

function getScriptProperty(key) {
  const value = PropertiesService.getScriptProperties().getProperty(key);
  if (!value) throw new ApiError(`Missing script property: ${key}`, 500);
  return value;
}

/** Test config (not part of the spec): when the Script Property
 *  TEST_MODE is "true", payment flows skip real Razorpay calls entirely
 *  (see Payments.js) so the whole portal can be exercised end-to-end
 *  before Razorpay keys are set up. Set TEST_MODE=false (or delete the
 *  property) to resume real payments — no other code changes needed. */
function isTestMode() {
  return PropertiesService.getScriptProperties().getProperty("TEST_MODE") === "true";
}

function getSpreadsheetId() {
  const explicit = PropertiesService.getScriptProperties().getProperty("SPREADSHEET_ID");
  if (explicit) return explicit;

  const bound = SpreadsheetApp.getActiveSpreadsheet();
  if (bound) return bound.getId();

  throw new ApiError(
    "No SPREADSHEET_ID script property, and this script is not bound to a Sheet.",
    500
  );
}

const CONFIG_CACHE_KEY = "configuration_rows";
const CONFIG_CACHE_SECONDS = 300; // 5 min, same as public stats

/** SpreadsheetApp.openById() cost scales with the whole file's size, not
 *  just the sheet being read — and getConfig() used to call it fresh on
 *  every single invocation. Several call sites read multiple keys per
 *  request (getFestivalInfo: 9, createDonation: 2, generateReceipt: 2,
 *  the Seva guideline seeding: 2), so as the spreadsheet has grown from
 *  real use this week, each of those requests was paying that full-open
 *  cost multiple times over. Caching the whole Configuration sheet here
 *  — the lowest common layer — fixes all of those at once instead of
 *  needing a separate cache at each call site. */
let configRowsMemo_ = null; // one request = one execution, so this never outlives a request
function getConfigRows_() {
  // Asked many times in one request (festival.get reads about forty values):
  // read the shared cache once, not once per value.
  if (configRowsMemo_) return configRowsMemo_;
  const cache = CacheService.getScriptCache();
  const cached = cache.get(CONFIG_CACHE_KEY);
  if (cached) return (configRowsMemo_ = JSON.parse(cached));
  const rows = rowsToObjects(getSheet(SHEETS.CONFIGURATION));
  cache.put(CONFIG_CACHE_KEY, JSON.stringify(rows), cacheTtl_(CONFIG_CACHE_SECONDS));
  return (configRowsMemo_ = rows);
}

/** Reads a value from the Configuration sheet (key/value rows). */
function getConfig(key, fallback) {
  const rows = getConfigRows_();
  const row = rows.find((r) => r.key === key);
  return row ? row.value : fallback;
}

/** Single source of truth for the festival's display name — was
 *  previously duplicated as an inline `getConfig("festival_name",
 *  "Ganesha Chathurthi 2026")` fallback in 8 separate files (Drive root
 *  folder naming, receipts, WhatsApp templates). A future deployment only
 *  ever needs to change the seeded Configuration row (Setup.js), not any
 *  of these fallback literals. */
function getFestivalName() {
  return getConfig("festival_name", "Ganesha Chathurthi 2026");
}

/** Sign-off line on the closing/wrap-up screens ("closing_message" key).
 *  Unset, only a Ganesha deployment keeps its traditional farewell; every
 *  other festival shows none until one is configured. */
function getClosingMessage() {
  const ganeshaDefault = /ganesh|ganpati|ganapati|vinayaka/i.test(getFestivalName())
    ? "Ganpati Bappa Morya! Pudhchya Varshi Lavkar Ya! 🙏"
    : "";
  return getConfig("closing_message", ganeshaDefault);
}

/** The community/society name — distinct from the festival name (e.g.
 *  "Brigade Woods" vs. "Ganesha Chathurthi 2026") and, unlike it, was
 *  previously hardcoded as a literal string in the receipt generator
 *  with no Configuration key backing it at all. */
function getCommunityName() {
  return getConfig("community_name", "Brigade Woods");
}

/** Lets an Operations admin replace the resident Home page's hero image
 *  from Settings instead of a developer swapping the bundled
 *  `/images/ganesha-hero.png` asset and redeploying — the same
 *  decode → Drive folder → createFile → setSharing pattern as
 *  `Bugs.js:reportBug`'s screenshot handling, with one deliberate
 *  difference: `file.getUrl()` is a Drive *viewer* page, not raw image
 *  bytes, so it can't be dropped into an `<img src>` the way every other
 *  upload in this app is (they're all rendered as links, never inline).
 *  The `thumbnail?id=` form below is the one that actually serves image
 *  bytes to a public, unauthenticated `<img>` tag. */
function uploadHeroImage(volunteer, image, mimeType) {
  requirePermission(volunteer, "Operations");
  const url = uploadDriveImage("Branding", image, mimeType, "hero-image");
  const before = getConfig("hero_image_url", "");
  setConfig("hero_image_url", url);
  logAudit(volunteer.email, "Uploaded hero image", "Configuration", "hero_image_url", before, url);
  return { heroImageUrl: url };
}

/** A picture shown full width on the resident Home page, under the festival
 *  name: a calendar of the festival's events, a poster, a map. Separate from the
 *  small hero image above. The setting `home_image_url` can also be typed
 *  straight into the Configuration sheet (a path on the site such as
 *  /images/calendar.jpg, or an https address). Sending no picture clears it. */
function uploadHomeImage(volunteer, image, mimeType) {
  requirePermission(volunteer, "Operations");
  const before = getConfig("home_image_url", "");
  if (!image) {
    setConfig("home_image_url", "");
    logAudit(volunteer.email, "Removed home page picture", "Configuration", "home_image_url", before, "");
    return { homeImageUrl: "" };
  }
  if (typeof image !== "string") throw new ApiError("Choose a picture to upload", 400);
  if (EVENT_IMAGE_TYPES.indexOf(String(mimeType)) === -1) {
    throw new ApiError("The picture must be a JPEG, PNG or WebP file", 400);
  }
  if (image.length > MAX_EVENT_IMAGE_BASE64_LENGTH) throw new ApiError("That picture is too large. Please use one under 4 MB", 400);
  const url = uploadDriveImage("Branding", image, mimeType, `home-picture-${Date.now()}`, 1400);
  setConfig("home_image_url", url);
  logAudit(volunteer.email, "Uploaded home page picture", "Configuration", "home_image_url", before, url);
  return { homeImageUrl: url };
}

/** The WhatsApp number residents are pointed to for things this app
 *  can't do itself (Report a Bug, requesting a change to a locked
 *  Community Dinner registration). Configurable so it doesn't need a
 *  code change to update — seeded into the Configuration sheet (so
 *  it's visible to edit in Settings) the first time an Operations
 *  admin opens it, same pattern as the Seva guideline defaults below. */
const ADMIN_WHATSAPP_DEFAULT = "919880766321";

function getAdminWhatsappNumber() {
  const existing = getConfig("admin_whatsapp_number", "");
  if (existing) return existing;
  setConfig("admin_whatsapp_number", ADMIN_WHATSAPP_DEFAULT);
  return ADMIN_WHATSAPP_DEFAULT;
}

/** Invalidated on every write below, so an admin's change takes effect
 *  on the very next read rather than waiting out the cache TTL.
 *
 *  The value cell is set to plain text before writing, so Sheets keeps
 *  exactly what was typed: otherwise "Dec 2026" became a date (served as
 *  "2026-11-30T18:30:00.000Z"), and a prefix or tagline that looks like a
 *  number or date could be silently converted too. Every reader already
 *  coerces with Number()/String() or accepts text, so storing text is safe. */
function setConfig(key, value) {
  const sheet = getSheet(SHEETS.CONFIGURATION);
  const valueCol = getHeaders(sheet).indexOf("value") + 1;
  let rowIndex = findRowIndexById(sheet, "key", key);
  if (rowIndex === -1) {
    appendObject(sheet, { key, value: "" });
    rowIndex = findRowIndexById(sheet, "key", key);
  }
  const text = value === null || value === undefined ? "" : String(value);
  sheet.getRange(rowIndex, valueCol).setNumberFormat("@").setValue(text);
  // The ID counters change on every sign-up and payment, and nothing on the
  // dashboard shows them, so they must not empty it.
  if (String(key).indexOf("counter_") !== 0) invalidateDashboardCache_();
  configRowsMemo_ = null;
  CacheService.getScriptCache().remove(CONFIG_CACHE_KEY);
}

const FESTIVAL_WRAPPED_UP_KEY = "festival_wrapped_up";

/** Off unless explicitly set to "true". */
function isFestivalWrappedUp() {
  return String(getConfig(FESTIVAL_WRAPPED_UP_KEY, "false")).trim().toLowerCase() === "true";
}

/** Once the festival has wrapped up, residents can no longer RSVP,
 *  register, upload songs, sign up for Seva or register for a dinner —
 *  enforced in those handlers, not just hidden in the UI. Donations have
 *  their own switch (donations_open), and viewing (My Stuff, receipts,
 *  feedback, photos) is unaffected. */
function requireFestivalActive() {
  if (isFestivalWrappedUp()) {
    throw new ApiError("The festival has wrapped up. Thank you for celebrating with us!", 409);
  }
}

function setFestivalWrappedUp(volunteer, wrapped) {
  requirePermission(volunteer, "Operations");
  const value = wrapped === true || String(wrapped).toLowerCase() === "true" ? "true" : "false";
  const before = getConfig(FESTIVAL_WRAPPED_UP_KEY, "false");
  setConfig(FESTIVAL_WRAPPED_UP_KEY, value);
  logAudit(
    volunteer.email,
    value === "true" ? "Marked festival wrapped up" : "Reopened festival",
    "Configuration",
    FESTIVAL_WRAPPED_UP_KEY,
    before,
    value
  );
  return { wrappedUp: value === "true" };
}

/** Configuration keys that touch money — where it goes (upi_vpa,
 *  upi_payee_name) or how much (donation_goal, min/maximum_donation).
 *  An Operations-only admin (no Finance permission) can manage every
 *  other operational setting, but never these — otherwise "no access
 *  to finance info" would still let them redirect where donations pay
 *  out to. */
const FINANCE_ONLY_CONFIG_KEYS = [
  "donation_goal",
  "minimum_donation",
  "maximum_donation",
  "upi_vpa",
  "upi_payee_name",
  "meal_pricing_mode",
  "meal_adult_price",
  "meal_child_price",
];

/** Festival configuration (spec §43) — lets volunteers change operational
 *  values without a code change. Seeds the per-area Seva guideline rows
 *  (Volunteers.js) with defaults on first read so they're visible here
 *  to edit even before anyone's been approved yet. Rows in
 *  FINANCE_ONLY_CONFIG_KEYS are left out entirely for an admin without
 *  the Finance permission, rather than just hidden client-side. */
function listConfig(volunteer) {
  requirePermission(volunteer, "Operations");
  seedVolunteerAreas();
  getAdminWhatsappNumber();
  const rows = getConfigRows_();
  if (volunteer.permissions.includes("Finance")) return rows;
  return rows.filter((r) => !FINANCE_ONLY_CONFIG_KEYS.includes(r.key));
}

function updateConfig(volunteer, updates) {
  requirePermission(volunteer, "Operations");
  const keys = Object.keys(updates || {});
  if (keys.some((k) => FINANCE_ONLY_CONFIG_KEYS.includes(k))) {
    requirePermission(volunteer, "Finance");
  }
  Object.entries(updates || {}).forEach(([key, value]) => {
    const before = getConfig(key, "");
    setConfig(key, value);
    logAudit(volunteer.email, "Updated configuration", "Configuration", key, before, value);
  });
  return listConfig(volunteer);
}
