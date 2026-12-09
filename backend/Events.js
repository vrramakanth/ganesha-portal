/** Festival events (spec §14–§16). Paid event registration is Phase 2
 *  (spec §48) — only free events can be registered for here; a paid event
 *  should stay DRAFT until that flow exists. */

/** Fixed nomination types offered for Cultural events. This is the master
 *  menu an organizer picks from per-event (via sub_categories below), not
 *  a set every Cultural event must offer — a Bhajan event and a general
 *  Cultural Program don't need the same options. */
const CULTURAL_SUB_CATEGORIES = ["Dance", "Vocal/Singing", "Instrument", "Recitation", "Other"];

/** Renamed option labels — a value already saved on an event's
 *  sub_categories (or on a past registration's sub_category) under an
 *  old name still needs to keep matching after the rename, without
 *  requiring every existing event to be re-saved by hand. */
const SUB_CATEGORY_ALIASES = { Vocal: "Vocal/Singing" };
function normalizeSubCategory(name) {
  return SUB_CATEGORY_ALIASES[name] || name;
}

/** Comma-joins a validated subset of CULTURAL_SUB_CATEGORIES for storage,
 *  or "" for a non-Cultural event — used by both create and edit so the
 *  column always reflects the current category. */
function buildSubCategories(category, subCategories) {
  if (category !== "Cultural") return "";
  const list = (Array.isArray(subCategories) ? subCategories : []).map(normalizeSubCategory);
  const invalid = list.filter((c) => !CULTURAL_SUB_CATEGORIES.includes(c));
  if (invalid.length) throw new ApiError(`Invalid sub-category: ${invalid.join(", ")}`, 400);
  return list.join(",");
}

const EVENTS_CACHE_KEY = "events_rows";
const EVENTS_CACHE_SECONDS = 30; // short — capacity/status changes should show up quickly

/** ensureColumn only runs on an actual cache miss — it only ever needs to
 *  touch the sheet once (the column either already exists or gets added
 *  here), so there's no reason to pay that extra sheet touch on every
 *  cached read too. */
function getEventRows_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get(EVENTS_CACHE_KEY);
  if (cached) return JSON.parse(cached);
  const sheet = getSheet(SHEETS.EVENTS);
  ensureColumn(sheet, "sub_categories");
  const rows = rowsToObjects(sheet);
  // Sheet row order is whatever order events were created/edited in, not
  // chronological — sort by date, then by start_time so same-day events
  // (e.g. a morning and an evening event) display in the order they occur.
  rows.sort((a, b) => {
    const dateDiff = new Date(a.date).getTime() - new Date(b.date).getTime();
    if (dateDiff !== 0) return dateDiff;
    return new Date(a.start_time).getTime() - new Date(b.start_time).getTime();
  });
  cache.put(EVENTS_CACHE_KEY, JSON.stringify(rows), cacheTtl_(EVENTS_CACHE_SECONDS));
  return rows;
}

/** Every event write (create/edit/status change) calls this immediately,
 *  so the TTL above is only a ceiling for anything that might miss an
 *  invalidation call — normal reads always see the latest write. */
function invalidateEventsCache() {
  CacheService.getScriptCache().remove(EVENTS_CACHE_KEY);
}

/** What the public events list leaves out. Both are for the organisers and the
 *  backend's own use (who created the event; the prefix for dinner tokens): the
 *  website never shows them, and the first is a personal email address. Inside
 *  the backend, getEvent and the rest still see the whole row. */
/** A picture an organiser picks from their own device for an event (the share
 *  card and the top of the event page). The website fits and compresses it
 *  first, so what arrives is a small JPEG; this keeps it in Drive, set so
 *  anyone with the link can view it, and hands back an address that serves the
 *  picture itself, which goes into the event's Share picture field. Only
 *  pictures are accepted, and only up to 4 MB. */
const EVENT_IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_EVENT_IMAGE_BASE64_LENGTH = 4 * 1024 * 1024 * 1.4; // about 4 MB of picture

function uploadEventImage(volunteer, image, mimeType) {
  requirePermission(volunteer, "Events");
  if (!image || typeof image !== "string") throw new ApiError("Choose a picture to upload", 400);
  if (EVENT_IMAGE_TYPES.indexOf(String(mimeType)) === -1) {
    throw new ApiError("The picture must be a JPEG, PNG or WebP file", 400);
  }
  if (image.length > MAX_EVENT_IMAGE_BASE64_LENGTH) throw new ApiError("That picture is too large. Please use one under 4 MB", 400);
  const url = uploadDriveImage("Event Pictures", image, mimeType, `event-picture-${Date.now()}`, 1200);
  logAudit(volunteer.email, "Uploaded an event picture", "Event", "", "", url);
  return { url };
}

const NON_PUBLIC_EVENT_COLUMNS = ["contact_volunteer", "token_code"];

function listEvents() {
  return getEventRows_().map((row) => {
    const publicRow = Object.assign({}, row);
    NON_PUBLIC_EVENT_COLUMNS.forEach((column) => delete publicRow[column]);
    return publicRow;
  });
}

/** Optional event columns, added on first save. A Flat Opt-in event's own
 *  wording, written by the organiser: the question residents answer, the kids
 *  question, and tips for the route sheet (one per line); blank means the
 *  frontend's neutral defaults, so no festival's wording is baked into the
 *  code. And extra days for an event that runs on more than one date. */
const LOOK_COLUMNS = [
  "look_primary",
  "look_accent",
  "look_decor",
  "look_image",
  "banner_title",
  "banner_headline",
  "banner_line",
  "feedback_chips",
];
const EXTRA_EVENT_COLUMNS = ["optin_question", "optin_kids_question", "optin_kid_details", "optin_tips", "more_dates"].concat(LOOK_COLUMNS);
const LOOK_DECORS = ["balloons", "pumpkin"];

/** An event's own look: link-card colours, decoration and picture, the banner
 *  at the top of its page, and the choices offered on its feedback form. All
 *  optional; blank means the festival's default look. Invalid colours,
 *  decorations and image addresses are dropped rather than stored. The look is
 *  only rewritten when the request carries it (an older admin page that
 *  doesn't know these fields leaves them alone). */
function lookFields_(payload) {
  const keys = ["lookPrimary", "lookAccent", "lookDecor", "lookImage", "bannerTitle", "bannerHeadline", "bannerLine", "feedbackChips"];
  if (!keys.some((k) => payload[k] !== undefined)) return {};
  const hex = (v) => (/^#[0-9a-fA-F]{6}$/.test(String(v || "").trim()) ? String(v).trim() : "");
  const image = String(payload.lookImage || "").trim();
  const chips = String(payload.feedbackChips || "")
    .split(/[,\n]/)
    .map((c) => c.trim().slice(0, 40))
    .filter(Boolean)
    .slice(0, 12)
    .join(", ");
  return {
    look_primary: hex(payload.lookPrimary),
    look_accent: hex(payload.lookAccent),
    look_decor: LOOK_DECORS.indexOf(String(payload.lookDecor || "")) === -1 ? "" : String(payload.lookDecor),
    look_image: /^(\/[A-Za-z0-9_\-./]+|https:\/\/[^\s]+)$/.test(image) ? image.slice(0, 500) : "",
    banner_title: String(payload.bannerTitle || "").trim().slice(0, 120),
    banner_headline: String(payload.bannerHeadline || "").trim().slice(0, 200),
    banner_line: String(payload.bannerLine || "").trim().slice(0, 400),
    feedback_chips: chips,
  };
}

function extraEventFields_(payload) {
  return Object.assign(
    {
      optin_question: String(payload.optinQuestion || "").trim(),
      optin_kids_question: String(payload.optinKidsQuestion || "").trim(),
      optin_kid_details: payload.optinKidDetails === true || String(payload.optinKidDetails).toLowerCase() === "true" ? "TRUE" : "",
      optin_tips: String(payload.optinTips || "").trim(),
      more_dates: moreDates_(payload.moreDates, payload.date),
    },
    lookFields_(payload)
  );
}

/** Extra days for a multi-day event (e.g. carols over three evenings), kept
 *  alongside the main `date` as comma-separated "YYYY-MM-DD HH:MM" (the time
 *  may be left off, meaning the event's own start time). Invalid entries and
 *  a bare repeat of the main date are dropped. */
function moreDates_(moreDates, mainDate) {
  const list = Array.isArray(moreDates) ? moreDates : String(moreDates || "").split(",");
  const days = list
    .map((d) => String(d).trim().replace(/\s+/, " "))
    .filter((d) => /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(d) && d !== String(mainDate));
  return [...new Set(days)].sort().join(",");
}

/** Rewrites the more_dates cell as plain text: a lone "2026-12-15 19:00"
 *  would otherwise be turned into a Sheets date-time. */
function writeMoreDatesAsText_(sheet, rowIndex, text) {
  const col = getHeaders(sheet).indexOf("more_dates") + 1;
  if (col > 0) sheet.getRange(rowIndex, col).setNumberFormat("@").setValue(text);
}

function createEvent(volunteer, payload) {
  requirePermission(volunteer, "Events");
  requireFields(payload, ["name", "date", "startTime", "location", "category"]);

  const sheet = getSheet(SHEETS.EVENTS);
  ensureColumn(sheet, "sub_categories");
  ensureColumn(sheet, "whatsapp_intro");
  ensureColumn(sheet, "unlisted");
  EXTRA_EVENT_COLUMNS.forEach((c) => ensureColumn(sheet, c));

  const event = {
    event_id: `EVT-${Utilities.getUuid().slice(0, 8)}`,
    name: payload.name,
    description: payload.description || "",
    date: payload.date,
    start_time: payload.startTime,
    end_time: payload.endTime || "",
    location: payload.location,
    category: payload.category,
    age_group: payload.ageGroup || "",
    capacity: payload.capacity || "",
    registration_required: payload.registrationRequired ? "TRUE" : "FALSE",
    registration_deadline: payload.registrationDeadline || "",
    fee: payload.fee || 0,
    status: payload.status || "DRAFT",
    contact_volunteer: volunteer.email,
    token_code: payload.tokenCode || "",
    sub_categories: buildSubCategories(payload.category, payload.subCategories),
    // Overrides the generic per-category WhatsApp share line (e.g. a
    // Cultural event that's specifically a devotional bhajan, not dance
    // or instruments) — left blank, the Share button falls back to the
    // category default (see buildWhatsAppShareUrl on the frontend).
    whatsapp_intro: payload.whatsappIntro || "",
    // Unlisted events are left out of the portal's own lists but still open
    // at their direct link (e.g. from the hub) and take registrations.
    unlisted: payload.unlisted ? "TRUE" : "FALSE",
    ...extraEventFields_(payload),
  };
  appendObject(sheet, event);
  writeMoreDatesAsText_(sheet, findRowIndexById(sheet, "event_id", event.event_id), event.more_dates);
  invalidateEventsCache();
  logAudit(volunteer.email, "Created event", "Event", event.event_id, "", event.name);
  return event;
}

/** Edits an existing event's details — the "Publish/Close/Cancel" buttons
 *  remain the only way to change status, so this deliberately never
 *  touches it, to keep lifecycle transitions on a single path. Lets an
 *  organizer fix a mistake (e.g. a Cultural event published with the
 *  wrong sub-categories) without deleting and recreating the event and
 *  losing its existing registrations. */
function updateEvent(volunteer, eventId, payload) {
  requirePermission(volunteer, "Events");
  requireFields(payload, ["name", "date", "startTime", "location", "category"]);

  return withLock(() => {
    const sheet = getSheet(SHEETS.EVENTS);
    ensureColumn(sheet, "sub_categories");
    ensureColumn(sheet, "whatsapp_intro");
    ensureColumn(sheet, "unlisted");
    EXTRA_EVENT_COLUMNS.forEach((c) => ensureColumn(sheet, c));
    const rowIndex = findRowIndexById(sheet, "event_id", eventId);
    if (rowIndex === -1) throw new ApiError("Unknown event", 404);
    const before = getRowObject(sheet, rowIndex);

    const fields = {
      name: payload.name,
      description: payload.description || "",
      date: payload.date,
      start_time: payload.startTime,
      end_time: payload.endTime || "",
      location: payload.location,
      category: payload.category,
      age_group: payload.ageGroup || "",
      capacity: payload.capacity || "",
      registration_required: payload.registrationRequired ? "TRUE" : "FALSE",
      registration_deadline: payload.registrationDeadline || "",
      fee: payload.fee || 0,
      sub_categories: buildSubCategories(payload.category, payload.subCategories),
      whatsapp_intro: payload.whatsappIntro || "",
      unlisted: payload.unlisted ? "TRUE" : "FALSE",
      ...extraEventFields_(payload),
    };
    updateRowFields(sheet, rowIndex, fields);
    writeMoreDatesAsText_(sheet, rowIndex, fields.more_dates);
    invalidateEventsCache();
    logAudit(volunteer.email, "Edited event", "Event", eventId, before.name, fields.name);
    return Object.assign({}, before, fields, { event_id: eventId });
  });
}

function getEvent(eventId) {
  const event = getEventRows_().find((e) => e.event_id === eventId);
  if (!event) throw new ApiError("Unknown event", 404);
  return event;
}

const EVENT_STATUSES = ["DRAFT", "OPEN", "FULL", "CLOSED", "CANCELLED", "COMPLETED"];

/** Publish/Close/Cancel on the admin Events page all funnel through
 *  here — a created event otherwise stays DRAFT (and so invisible to
 *  residents, per listEvents' status !== "DRAFT" filter on the
 *  frontend) forever, with no in-app way to change that (spec §14's
 *  status lifecycle existed on paper but had no way to actually move
 *  through it). CANCELLED/COMPLETED are treated as terminal — nothing
 *  meaningful to do with an event that's already been called off or
 *  has already happened. */
function updateEventStatus(volunteer, eventId, status) {
  requirePermission(volunteer, "Events");
  if (!EVENT_STATUSES.includes(status)) throw new ApiError(`Invalid status: ${status}`, 400);

  return withLock(() => {
    const sheet = getSheet(SHEETS.EVENTS);
    const rowIndex = findRowIndexById(sheet, "event_id", eventId);
    if (rowIndex === -1) throw new ApiError("Unknown event", 404);
    const before = getRowObject(sheet, rowIndex);
    if (before.status === "CANCELLED" || before.status === "COMPLETED") {
      throw new ApiError(`Cannot change status of a ${before.status.toLowerCase()} event`, 400);
    }

    updateRowFields(sheet, rowIndex, { status });
    invalidateEventsCache();
    logAudit(volunteer.email, "Updated event status", "Event", eventId, before.status, status);
    return { eventId, status };
  });
}

/** A deliberately anonymous "are you coming" tally — no mobile, no
 *  identity, just a count, so it's a one-tap reaction rather than a form.
 *  Kept entirely separate from the Event Registrations flow (§15), which
 *  still exists for events that actually need structured signup. Not
 *  audited, same reasoning as not collecting identity: there's no "who"
 *  to log against. */
function rsvpEvent(eventId, response, requestId) {
  requireFestivalActive();
  if (response !== "YES" && response !== "NO") {
    throw new ApiError(`Invalid RSVP response: ${response}`, 400);
  }
  const rid = cleanRequestId_(requestId);
  return withLock(() => {
    // A phone that sends the same tap again (after a timeout) must not count
    // twice: remember each tap's answer for a few hours.
    const cache = CacheService.getScriptCache();
    const seenKey = rid ? `rsvp_once_${rid}` : null;
    const seen = seenKey ? cache.get(seenKey) : null;
    if (seen) return JSON.parse(seen);

    const sheet = getSheet(SHEETS.EVENTS);
    ensureColumn(sheet, "rsvp_yes");
    ensureColumn(sheet, "rsvp_no");
    const rowIndex = findRowIndexById(sheet, "event_id", eventId);
    if (rowIndex === -1) throw new ApiError("Unknown event", 404);
    const before = getRowObject(sheet, rowIndex);
    const field = response === "YES" ? "rsvp_yes" : "rsvp_no";
    const updated = (Number(before[field]) || 0) + 1;
    updateRowFields(sheet, rowIndex, { [field]: updated });
    invalidateEventsCache();
    const result = {
      eventId,
      rsvpYes: Number(field === "rsvp_yes" ? updated : before.rsvp_yes) || 0,
      rsvpNo: Number(field === "rsvp_no" ? updated : before.rsvp_no) || 0,
    };
    if (seenKey) {
      try {
        cache.put(seenKey, JSON.stringify(result), 21600);
      } catch (e) {
        // best effort
      }
    }
    return result;
  });
}

/** A client-made id for one sign-up attempt, so sending it again can be
 *  recognised. Anything else (missing, odd) means "no id": behave as before. */
function cleanRequestId_(requestId) {
  const id = String(requestId || "").trim();
  return /^[A-Za-z0-9-]{8,64}$/.test(id) ? id : "";
}

/** "Is your flat taking part?" — for an event of category "Flat Opt-in"
 *  (e.g. Trick or Treat, where children visit only the flats that said yes).
 *  One answer per flat, so answering again simply changes it. The sheet is
 *  created on first use, like Feedback. */
const FLAT_OPT_IN_CATEGORY = "Flat Opt-in";

function getFlatParticipationSheet() {
  const ss = getSpreadsheet();
  let sheet = ss.getSheetByName(SHEETS.FLAT_PARTICIPATION);
  if (!sheet) {
    sheet = ss.insertSheet(SHEETS.FLAT_PARTICIPATION);
    const headers = SHEET_SCHEMAS[SHEETS.FLAT_PARTICIPATION];
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function requireFlatOptInEvent(eventId) {
  const event = getEvent(eventId);
  if (event.category !== FLAT_OPT_IN_CATEGORY) throw new ApiError("This event doesn't collect flat participation", 400);
  return event;
}

const CHILD_GENDERS = ["Boy", "Girl", "Other"];

/** The children a flat lists for an event that asks for each child's details.
 *  Every child needs a name, an age from 0 to 99 and a gender from the list;
 *  anything else is refused so the organiser's list stays clean. */
function cleanChildren_(children) {
  if (!Array.isArray(children)) throw new ApiError("Children must be a list", 400);
  if (children.length > 20) throw new ApiError("You can add up to 20 children", 400);
  return children.map((c, i) => {
    const name = String((c && c.name) || "").trim().slice(0, 60);
    const age = Number(c && c.age);
    const gender = String((c && c.gender) || "").trim();
    if (!name) throw new ApiError("Child " + (i + 1) + ": please enter a name", 400);
    if (!Number.isInteger(age) || age < 0 || age > 99) throw new ApiError("Child " + (i + 1) + ": age must be a whole number", 400);
    if (CHILD_GENDERS.indexOf(gender) === -1) throw new ApiError("Child " + (i + 1) + ": choose Boy, Girl or Other", 400);
    return { name: name, age: age, gender: gender };
  });
}

function setFlatParticipation({ eventId, block, flatNumber, participating, kids, children, mobile }) {
  requireFestivalActive();
  requireFields({ eventId, block, flatNumber }, ["eventId", "block", "flatNumber"]);
  const event = requireFlatOptInEvent(eventId);
  if (event.status !== "OPEN") throw new ApiError("This is not open for answers right now", 400);
  validateBlock(block);
  const flat = String(flatNumber).trim();
  if (!/^\d{3}$/.test(flat)) throw new ApiError("Flat number must be 3 digits, e.g. 005", 400);
  const yes = participating === true || String(participating).toLowerCase() === "true";
  // How many children from this flat will go trick-or-treating — separate
  // from whether the flat opens its door, so a flat can send kids out
  // without welcoming visitors, or the other way round.
  // An event that asks for each child's details sends a list instead of a
  // count; the count is then the length of the list, and a contact number is
  // needed so the organisers can reach the flat.
  const detailed = children !== undefined && String(event.optin_kid_details).toUpperCase() === "TRUE";
  const kidList = detailed ? cleanChildren_(children) : null;
  const contact = String(mobile || "").trim();
  if (kidList && kidList.length > 0 && !/^[6-9]\d{9}$/.test(contact)) {
    throw new ApiError("Please enter a 10-digit mobile number", 400);
  }
  const kidsNum = kidList ? kidList.length : kids === undefined || kids === "" || kids === null ? 0 : Number(kids);
  if (!Number.isInteger(kidsNum) || kidsNum < 0 || kidsNum > 20) {
    throw new ApiError("Number of kids must be a whole number from 0 to 20", 400);
  }

  return withLock(() => {
    const sheet = getFlatParticipationSheet();
    ensureColumn(sheet, "kids");
    ensureColumn(sheet, "children");
    ensureColumn(sheet, "mobile");
    const rows = rowsToObjects(sheet);
    const index = rows.findIndex(
      (r) =>
        String(r.event_id) === String(eventId) &&
        String(r.block).toUpperCase() === String(block).toUpperCase() &&
        String(r.flat_number).padStart(3, "0") === flat
    );
    const fields = { participating: yes ? "TRUE" : "FALSE", kids: kidsNum, updated_at: new Date() };
    if (kidList) {
      fields.children = JSON.stringify(kidList);
      fields.mobile = kidList.length > 0 ? "'" + contact : "";
    }
    if (index === -1) {
      appendObject(sheet, Object.assign({ event_id: eventId, block: String(block).toUpperCase(), flat_number: "'" + flat }, fields));
    } else {
      setRowFields_(sheet, index + 2, fields);
    }
    return { eventId, block: String(block).toUpperCase(), flatNumber: flat, participating: yes, kids: kidsNum };
  });
}

/** For organisers: every child listed for a Flat Opt-in event, by flat, with
 *  the flat's contact number. Never exposed to residents. */
function listFlatKids(volunteer, eventId) {
  requirePermission(volunteer, "Events");
  requireFields({ eventId }, ["eventId"]);
  requireFlatOptInEvent(eventId);
  const sheet = getFlatParticipationSheet();
  ensureColumn(sheet, "children");
  ensureColumn(sheet, "mobile");
  return rowsToObjects(sheet)
    .filter((r) => String(r.event_id) === String(eventId) && r.children)
    .map((r) => {
      let kids = [];
      try {
        kids = JSON.parse(String(r.children));
      } catch (err) {
        kids = [];
      }
      return {
        block: String(r.block).toUpperCase(),
        flat_number: String(r.flat_number).replace(/^'/, "").padStart(3, "0"),
        mobile: String(r.mobile || "").replace(/^'/, ""),
        children: kids,
      };
    })
    .filter((r) => r.children.length > 0)
    .sort((a, b) => (a.block === b.block ? a.flat_number.localeCompare(b.flat_number) : a.block.localeCompare(b.block)));
}

/** The flats that said yes (block, flat), sorted, how many said no, and the
 *  total children going out (and from how many flats). */
function listFlatParticipation(eventId) {
  requireFields({ eventId }, ["eventId"]);
  requireFlatOptInEvent(eventId);
  const rows = rowsToObjects(getFlatParticipationSheet()).filter((r) => String(r.event_id) === String(eventId));
  const isYes = (r) => r.participating === true || String(r.participating).toUpperCase() === "TRUE";
  const flats = rows
    .filter(isYes)
    .map((r) => ({ block: String(r.block).toUpperCase(), flat_number: String(r.flat_number).replace(/^'/, "").padStart(3, "0") }))
    .sort((a, b) => (a.block === b.block ? a.flat_number.localeCompare(b.flat_number) : a.block.localeCompare(b.block)));
  const kidCounts = rows.map((r) => Number(r.kids) || 0);
  return {
    participating: flats,
    notParticipating: rows.filter((r) => !isYes(r)).length,
    kidsTotal: kidCounts.reduce((sum, n) => sum + n, 0),
    kidsFlats: kidCounts.filter((n) => n > 0).length,
  };
}

const MAX_SONG_BASE64_LENGTH = 14 * 1024 * 1024; // ~10MB raw — comfortably covers a full song at typical MP3 bitrates

function getCulturalSongsFolder() {
  const rootName = getFestivalName();
  const root = getOrCreateFolder(DriveApp.getRootFolder(), rootName);
  return getOrCreateFolder(root, "Cultural Songs");
}

/** Same fails-soft pattern as savePaymentScreenshot/saveExpenseScreenshot
 *  — a Drive hiccup shouldn't block the nomination itself, since the song
 *  can always be added or replaced later via updateRegistrationSong. */
function saveSongFile(base64Audio, mimeType, fileName) {
  if (!base64Audio) return "";
  if (base64Audio.length > MAX_SONG_BASE64_LENGTH) {
    throw new ApiError("Song file is too large — please keep it under 10MB", 400);
  }
  try {
    const bytes = Utilities.base64Decode(base64Audio);
    const blob = Utilities.newBlob(bytes, mimeType || "audio/mpeg", fileName || "song.mp3");
    const file = getCulturalSongsFolder().createFile(blob);
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    return file.getUrl();
  } catch (err) {
    return "";
  }
}

/** A rejected nomination frees its slot back up, same as a cancelled
 *  one — only PENDING_REVIEW and CONFIRMED hold capacity. */
function countRegistrations(eventId) {
  // Two columns, not the whole sheet.
  return rowsToObjectsCols_(getSheet(SHEETS.EVENT_REGISTRATIONS), ["event_id", "status"]).filter(
    (r) => r.event_id === eventId && r.status !== "CANCELLED" && r.status !== "REJECTED"
  ).length;
}

/** `mobile` is the registering resident's own contact — it's how "My
 *  Registrations" looks results up (spec §6: no OTP session yet, so
 *  mobile doubles as the identity key everywhere). `parentName`/
 *  `parentMobile` are kept separate and optional, for the children's-event
 *  form fields in spec §15 — they're display-only, not used for lookup. */
function registerForEvent({ eventId, participantName, participantAge, block, flatNumber, mobile, parentName, parentMobile, subCategory, song, songMimeType, comments, requestId }) {
  requireFestivalActive();
  requireFields({ eventId, participantName, block, flatNumber, mobile }, [
    "eventId",
    "participantName",
    "block",
    "flatNumber",
    "mobile",
  ]);
  const event = getEvent(eventId);
  if (event.status !== "OPEN") throw new ApiError("Registration is not open for this event", 400);
  if (Number(event.fee || 0) > 0) {
    throw new ApiError("Paid event registration is not yet supported", 400);
  }
  validateBlock(block);

  const normalizedSubCategory = normalizeSubCategory(subCategory);
  if (event.category === "Cultural") {
    const allowed = String(event.sub_categories || "")
      .split(",")
      .map((s) => normalizeSubCategory(s.trim()))
      .filter(Boolean);
    const options = allowed.length ? allowed : CULTURAL_SUB_CATEGORIES;
    if (!options.includes(normalizedSubCategory)) {
      throw new ApiError(`Pick a performance type: ${options.join(", ")}`, 400);
    }
  }

  const resident = upsertResident({ name: participantName, mobile, block, flatNumber });
  const sheet = getSheet(SHEETS.EVENT_REGISTRATIONS);
  ensureColumn(sheet, "sub_category");
  ensureColumn(sheet, "song_url");
  ensureColumn(sheet, "comments");
  ensureColumn(sheet, "reviewed_by");
  ensureColumn(sheet, "reviewed_at");
  ensureColumn(sheet, "rejection_reason");
  ensureColumn(sheet, "request_id");

  // Sending the same sign-up again (a phone retrying after a timeout) hands
  // back the first one instead of adding a second.
  const rid = cleanRequestId_(requestId);
  const earlier = () => {
    const at = rid ? findRowIndexById(sheet, "request_id", rid) : -1;
    return at === -1 ? null : getRowObject(sheet, at);
  };
  const already = earlier();
  if (already) return already;

  // The capacity check, the next id and the new row happen together under the
  // lock. Done separately, two sign-ups at the same moment could be given the
  // same id, or both squeeze into the last place.
  const made = withLock(() => {
    const again = earlier();
    if (again) return { registration: again, duplicate: true };
    if (event.capacity && countRegistrations(eventId) >= Number(event.capacity)) {
      throw new ApiError("REGISTRATION_FULL", 409);
    }
    const registrationId = generateRegistrationId();
    const registration = {
      registration_id: registrationId,
      event_id: eventId,
      resident_id: resident.resident_id,
      participant_name: participantName,
      participant_age: participantAge || "",
      block,
      flat_number: flatNumber,
      mobile,
      parent_name: parentName || "",
      parent_mobile: parentMobile || "",
      // Cultural events validate and keep a performance type; Kids Stall events
      // keep the stall type and the stall answers (kids, tables, chairs, power,
      // fee and payment lines) that the sign-up form writes into the comments.
      // Every other kind of event stores neither.
      sub_category:
        event.category === "Cultural"
          ? normalizedSubCategory
          : event.category === "Kids Stall"
            ? String(subCategory || "").trim().slice(0, 60)
            : "",
      song_url: "",
      comments:
        event.category === "Cultural"
          ? comments || ""
          : event.category === "Kids Stall"
            ? String(comments || "").slice(0, 2000)
            : "",
      status: "PENDING_REVIEW",
      reviewed_by: "",
      reviewed_at: "",
      rejection_reason: "",
      check_in_at: "",
      created_at: new Date(),
      request_id: rid,
    };
    appendObject(sheet, registration);
    return { registration, duplicate: false };
  });
  if (made.duplicate) return made.registration;

  // The song goes up to Drive after the lock is released: an upload takes
  // seconds, and everyone else's sign-up would wait behind it.
  const registration = made.registration;
  if (event.category === "Cultural" && song) {
    const songUrl = saveSongFile(song, songMimeType, `${registration.registration_id}.mp3`);
    if (songUrl) {
      const at = findRowIndexById(sheet, "registration_id", registration.registration_id);
      if (at !== -1) updateRowFields(sheet, at, { song_url: songUrl });
      registration.song_url = songUrl;
    }
  }
  return registration;
}

/** Lets a resident come back and add or replace their song after
 *  submitting — useful right up to the event, since they may not have
 *  had the final recording ready at registration time. `mobile` doubles
 *  as the ownership check (spec §6: no OTP session, so it's the identity
 *  key everywhere) — same trust model as every other resident-facing
 *  lookup in this app, not a new security bar. Blocked once a
 *  registration is REJECTED/CANCELLED — nothing to prepare for anymore. */
function updateRegistrationSong({ registrationId, mobile, song, songMimeType }) {
  requireFestivalActive();
  requireFields({ registrationId, mobile, song }, ["registrationId", "mobile", "song"]);
  return withLock(() => {
    const sheet = getSheet(SHEETS.EVENT_REGISTRATIONS);
    ensureColumn(sheet, "song_url");
    const rowIndex = findRowIndexById(sheet, "registration_id", registrationId);
    if (rowIndex === -1) throw new ApiError("Unknown registration", 404);
    const registration = getRowObject(sheet, rowIndex);
    if (String(registration.mobile) !== String(mobile)) {
      throw new ApiError("Unknown registration", 404);
    }
    if (registration.status === "REJECTED" || registration.status === "CANCELLED") {
      throw new ApiError(`Cannot update the song for a ${registration.status.toLowerCase()} registration`, 400);
    }

    const songUrl = saveSongFile(song, songMimeType, `${registrationId}.mp3`);
    if (!songUrl) throw new ApiError("Could not save the song — please try again", 500);
    updateRowFields(sheet, rowIndex, { song_url: songUrl });
    return { registrationId, songUrl };
  });
}

/** Every nomination lands here first (spec §15 registration form, now
 *  gated the same way donations are — Decision 4's "never trust a
 *  client claim" applies just as well to "I'm eligible for this event"
 *  as it does to payment). A volunteer's approve/reject is the only way
 *  out of PENDING_REVIEW; check-in below refuses anything else. */
function readAllRegistrations_() {
  return cachedSheetRows_(SHEETS.EVENT_REGISTRATIONS, () => {
    const sheet = getSheet(SHEETS.EVENT_REGISTRATIONS);
    ensureColumn(sheet, "song_url");
    ensureColumn(sheet, "comments");
    return rowsToObjects(sheet);
  });
}

function listPendingRegistrations(volunteer) {
  requirePermission(volunteer, "Events");
  return readAllRegistrations_().filter((r) => r.status === "PENDING_REVIEW");
}

/** The full roster across every event, for organizer planning/headcounts
 *  — distinct from listPendingRegistrations above, which is specifically
 *  the review queue. Includes every status (including REJECTED) rather
 *  than filtering, so the report reflects the complete picture; the
 *  frontend is what turns this into something quick to scan. */
function listAllRegistrations(volunteer) {
  requirePermission(volunteer, "Events");
  return readAllRegistrations_();
}

function approveRegistration(volunteer, registrationId) {
  requirePermission(volunteer, "Events");
  return withLock(() => {
    const sheet = getSheet(SHEETS.EVENT_REGISTRATIONS);
    ensureColumn(sheet, "reviewed_by");
    ensureColumn(sheet, "reviewed_at");
    ensureColumn(sheet, "rejection_reason");
    const rowIndex = findRowIndexById(sheet, "registration_id", registrationId);
    if (rowIndex === -1) throw new ApiError("Unknown registration", 404);
    const before = getRowObject(sheet, rowIndex);
    if (before.status !== "PENDING_REVIEW") {
      throw new ApiError(`Cannot approve a registration that is ${before.status}`, 400);
    }

    const fields = { status: "CONFIRMED", reviewed_by: volunteer.email, reviewed_at: new Date() };
    updateRowFields(sheet, rowIndex, fields);
    logAudit(volunteer.email, "Approved event registration", "EventRegistration", registrationId, "PENDING_REVIEW", "CONFIRMED");
    return Object.assign({}, before, fields, { registration_id: registrationId });
  });
}

function rejectRegistration(volunteer, registrationId, reason) {
  requirePermission(volunteer, "Events");
  return withLock(() => {
    const sheet = getSheet(SHEETS.EVENT_REGISTRATIONS);
    ensureColumn(sheet, "reviewed_by");
    ensureColumn(sheet, "reviewed_at");
    ensureColumn(sheet, "rejection_reason");
    const rowIndex = findRowIndexById(sheet, "registration_id", registrationId);
    if (rowIndex === -1) throw new ApiError("Unknown registration", 404);
    const before = getRowObject(sheet, rowIndex);
    if (before.status !== "PENDING_REVIEW") {
      throw new ApiError(`Cannot reject a registration that is ${before.status}`, 400);
    }

    const fields = {
      status: "REJECTED",
      reviewed_by: volunteer.email,
      reviewed_at: new Date(),
      rejection_reason: reason || "",
    };
    updateRowFields(sheet, rowIndex, fields);
    logAudit(volunteer.email, "Rejected event registration", "EventRegistration", registrationId, "PENDING_REVIEW", "REJECTED");
    return Object.assign({}, before, fields, { registration_id: registrationId });
  });
}

/** Sets one labelled line ("Payment ref: …") in a registration's comments,
 *  replacing the line if it is there and adding it if not. */
function setCommentLine_(comments, label, value) {
  const lines = String(comments || "").split("\n").filter((l) => l.trim() !== "");
  const prefix = label.toLowerCase() + ":";
  const index = lines.findIndex((l) => l.toLowerCase().startsWith(prefix));
  const line = `${label}: ${value}`;
  if (index === -1) lines.push(line);
  else lines[index] = line;
  return lines.join("\n");
}

/** An organiser records the UPI reference for a stall's table fee and marks it
 *  checked against the bank. For parents who paid but never typed the
 *  reference, or whose stall was sent before the payment step existed. The
 *  facts are kept as labelled lines in the registration's comments, the same
 *  place the sign-up form puts them, so nothing else needs to change. */
function recordRegistrationPayment(volunteer, registrationId, reference, amount) {
  requirePermission(volunteer, "Events");
  const ref = String(reference || "").trim();
  if (!ref) throw new ApiError("Enter the UPI reference (UTR) from the bank record", 400);
  return withLock(() => {
    const sheet = getSheet(SHEETS.EVENT_REGISTRATIONS);
    ensureColumn(sheet, "comments");
    const rowIndex = findRowIndexById(sheet, "registration_id", registrationId);
    if (rowIndex === -1) throw new ApiError("Unknown registration", 404);
    const before = getRowObject(sheet, rowIndex);
    let comments = String(before.comments || "");
    const amountNum = Number(amount);
    if (amountNum > 0 && !/^table fee due:/im.test(comments)) comments = setCommentLine_(comments, "Table fee due", String(amountNum));
    comments = setCommentLine_(comments, "Payment ref", ref);
    comments = setCommentLine_(
      comments,
      "Payment verified",
      `${volunteer.email} on ${Utilities.formatDate(new Date(), "Asia/Kolkata", "d MMM yyyy")}`
    );
    updateRowFields(sheet, rowIndex, { comments });
    logAudit(volunteer.email, "Recorded stall payment", "EventRegistration", registrationId, String(before.comments || ""), comments);
    return Object.assign({}, before, { comments, registration_id: registrationId });
  });
}

/** An organiser fills in or corrects a stall's details (idea, kids, tables,
 *  chairs, power, other needs) for a sign-up whose details were lost or
 *  need changing. Only the stall lines are written; payment lines are left as
 *  they are, except the amount due, which follows the tables unless a payment
 *  has already been verified. */
function updateRegistrationStall(volunteer, registrationId, d) {
  requirePermission(volunteer, "Events");
  d = d || {};
  const num = (v) => Math.max(0, Math.min(50, Math.floor(Number(v) || 0)));
  const idea = String(d.idea || "").trim().slice(0, 300);
  if (!idea) throw new ApiError("Enter what the stall will be", 400);
  return withLock(() => {
    const sheet = getSheet(SHEETS.EVENT_REGISTRATIONS);
    ensureColumn(sheet, "comments");
    ensureColumn(sheet, "sub_category");
    const rowIndex = findRowIndexById(sheet, "registration_id", registrationId);
    if (rowIndex === -1) throw new ApiError("Unknown registration", 404);
    const before = getRowObject(sheet, rowIndex);
    let comments = String(before.comments || "");
    const power = d.power ? "Yes" + (String(d.powerDetails || "").trim() ? ": " + String(d.powerDetails).trim().slice(0, 200) : "") : "No";
    comments = setCommentLine_(comments, "Stall", idea.replace(/\n/g, " "));
    comments = setCommentLine_(comments, "Kids at stall", String(num(d.kids)));
    comments = setCommentLine_(comments, "Tables", String(num(d.tables)));
    comments = setCommentLine_(comments, "Chairs", String(num(d.chairs)));
    comments = setCommentLine_(comments, "Power", power);
    const other = String(d.other || "").replace(/\n/g, " ").trim().slice(0, 300);
    if (other) comments = setCommentLine_(comments, "Other needs", other);
    else comments = comments.split("\n").filter((l) => !/^other needs:/i.test(l)).join("\n");
    const fee = Number(d.fee);
    if (fee >= 0 && d.fee !== undefined && d.fee !== null && !/^payment verified:/im.test(comments)) {
      comments = setCommentLine_(comments, "Table fee due", String(Math.floor(fee)));
      if (!/^payment ref:/im.test(comments)) comments = setCommentLine_(comments, "Payment ref", "none yet");
    }
    const fields = { comments };
    const type = String(d.stallType || "").trim().slice(0, 60);
    if (type) fields.sub_category = type;
    updateRowFields(sheet, rowIndex, fields);
    logAudit(volunteer.email, "Edited stall details", "EventRegistration", registrationId, String(before.comments || ""), comments);
    return Object.assign({}, before, fields, { registration_id: registrationId });
  });
}

/** A parent adds the UPI reference to their own stall sign-up after paying.
 *  Checked by registration ID and the mobile number it was made with (the
 *  same identity the rest of "My Stuff" uses). It only records the reference:
 *  nothing is marked paid until an organiser verifies it against the bank, so
 *  a verified payment can't be changed, and a rejected or cancelled sign-up
 *  takes none. */
function addRegistrationPaymentRef({ registrationId, mobile, reference }) {
  requireFields({ registrationId, mobile, reference }, ["registrationId", "mobile", "reference"]);
  const ref = String(reference).trim();
  if (!/^[A-Za-z0-9-]{6,30}$/.test(ref)) {
    throw new ApiError("That doesn't look like a UPI reference. It is usually 12 digits, shown as UTR in your payment app", 400);
  }
  return withLock(() => {
    const sheet = getSheet(SHEETS.EVENT_REGISTRATIONS);
    ensureColumn(sheet, "comments");
    const rowIndex = findRowIndexById(sheet, "registration_id", registrationId);
    if (rowIndex === -1) throw new ApiError("Unknown registration", 404);
    const before = getRowObject(sheet, rowIndex);
    if (String(before.mobile) !== String(mobile)) throw new ApiError("Unknown registration", 404);
    if (before.status === "REJECTED" || before.status === "CANCELLED") {
      throw new ApiError(`Cannot add a payment to a ${String(before.status).toLowerCase()} registration`, 400);
    }
    const comments = String(before.comments || "");
    if (/^payment verified:/im.test(comments)) return { registrationId, alreadyVerified: true };
    updateRowFields(sheet, rowIndex, { comments: setCommentLine_(comments, "Payment ref", ref) });
    return { registrationId, alreadyVerified: false };
  });
}

function listRegistrationsByMobile(mobile) {
  requireFields({ mobile }, ["mobile"]);
  const sheet = getSheet(SHEETS.EVENT_REGISTRATIONS);
  ensureColumn(sheet, "song_url");
  ensureColumn(sheet, "comments");
  return rowsToObjects(sheet).filter((r) => String(r.mobile) === String(mobile));
}

function listRegistrationsForEvent(volunteer, eventId) {
  requirePermission(volunteer, "Events");
  return readAllRegistrations_().filter((r) => r.event_id === eventId);
}

/** Idempotent — scanning an already-checked-in registration reports
 *  ALREADY_CHECKED_IN rather than erroring or double-counting (spec §16).
 *  A registration that was never approved (or was rejected) can't be
 *  checked in at all — otherwise the review step would just be
 *  cosmetic, bypassable by walking up to the door regardless. */
function checkInRegistration(volunteer, registrationId) {
  requirePermission(volunteer, "Events");
  return withLock(() => {
    const sheet = getSheet(SHEETS.EVENT_REGISTRATIONS);
    const rowIndex = findRowIndexById(sheet, "registration_id", registrationId);
    if (rowIndex === -1) throw new ApiError("Unknown registration", 404);
    const registration = getRowObject(sheet, rowIndex);

    if (registration.status === "REJECTED") {
      throw new ApiError("This registration was rejected", 400);
    }
    if (registration.status === "PENDING_REVIEW") {
      throw new ApiError("This registration hasn't been approved yet", 400);
    }

    if (registration.check_in_at) {
      return { registrationId, alreadyCheckedIn: true, checkedInAt: registration.check_in_at };
    }
    const now = new Date();
    updateRowFields(sheet, rowIndex, { check_in_at: now });
    return { registrationId, alreadyCheckedIn: false, checkedInAt: now };
  });
}
