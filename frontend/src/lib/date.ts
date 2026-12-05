export function formatEventWhen(dateStr: string): string {
  const date = new Date(dateStr);
  const today = new Date();
  const tomorrow = new Date();
  tomorrow.setDate(today.getDate() + 1);

  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

  if (sameDay(date, today)) return "Today";
  if (sameDay(date, tomorrow)) return "Tomorrow";
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

export function formatCurrency(amount: number): string {
  return `₹${Math.round(amount).toLocaleString("en-IN")}`;
}

/** A plain "18 Sep 2026". Forced to Asia/Kolkata rather than the
 *  viewer's own device timezone, since this app is Brigade-Woods-only
 *  regardless of where someone happens to be checking it from. */
export function formatEventDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
}

/** Time-only cells (start_time/end_time) round-trip through Sheets on
 *  its classic Dec-30-1899 epoch date. The IANA tz database's
 *  Asia/Kolkata offset for 1899 is the pre-1906 historical +5:21:10
 *  ("Madras local mean time"), not the modern +5:30 — so naively
 *  reading UTC hours/minutes (or converting with today's +5:30 by
 *  hand) is off by ~9 minutes. Letting Intl apply Asia/Kolkata's own
 *  (historically correct) rule for that literal date reverses the
 *  exact same quirk Apps Script applied when writing it, and matches
 *  what Sheets itself displays for the cell. */
export function formatEventTime(timeStr: string): string {
  // en-IN renders am/pm lowercase; uppercase for a cleaner look (a
  // no-op on the digits/colon, so safe to apply to the whole string).
  return new Date(timeStr)
    .toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" })
    .toUpperCase();
}

/** "2026-09-18", for prefilling an <input type="date"> when editing an
 *  event — same Asia/Kolkata rule as formatEventDate, just machine-shaped. */
export function toDateInputValue(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
}

/** "17:30", for prefilling an <input type="time"> when editing an event —
 *  same historical-offset correction as formatEventTime, just 24-hour and
 *  machine-shaped instead of "5:30 PM". */
export function toTimeInputValue(timeStr: string): string {
  return new Date(timeStr).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "Asia/Kolkata",
  });
}

const MONTH_INDEX: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** Parses the festival's "dates" config (e.g. "14-20 Sep 2026") into
 *  individual selectable days. Returns [] if the string doesn't match
 *  that format — callers should handle an empty list gracefully. */
export function parseFestivalDateRange(dates: string): { iso: string; label: string }[] {
  const match = dates.trim().match(/^(\d{1,2})-(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})$/);
  if (!match) return [];
  const [, startDay, endDay, monthName, year] = match;
  const month = MONTH_INDEX[monthName.slice(0, 3).toLowerCase()];
  if (month === undefined) return [];

  const days: { iso: string; label: string }[] = [];
  for (let day = Number(startDay); day <= Number(endDay); day++) {
    const date = new Date(Number(year), month, day);
    days.push({
      iso: date.toISOString().slice(0, 10),
      label: date.toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
    });
  }
  return days;
}

type MultiDayEvent = { date: string; start_time: string; more_dates?: string };

/** One day an event runs on: "YYYY-MM-DD" and "HH:MM" (24-hour), both India time. */
export type EventOccurrence = { day: string; time: string };

/** Every day an event runs on, sorted: its main date and start time, plus any
 *  extra days in `more_dates` (comma-separated "YYYY-MM-DD HH:MM"; an entry
 *  with no time uses the event's start time). An older entry that Sheets
 *  turned into a timestamp is read as its India-time date. */
export function eventOccurrences(event: MultiDayEvent): EventOccurrence[] {
  const mainTime = event.start_time && !Number.isNaN(new Date(event.start_time).getTime())
    ? toTimeInputValue(event.start_time)
    : "";
  const out: EventOccurrence[] = [];
  if (!Number.isNaN(new Date(event.date).getTime())) out.push({ day: toDateInputValue(event.date), time: mainTime });
  for (const raw of String(event.more_dates ?? "").split(",")) {
    const entry = raw.trim();
    const m = entry.match(/^(\d{4}-\d{2}-\d{2})(?:[ T](\d{2}:\d{2}))?$/);
    if (m) out.push({ day: m[1], time: m[2] ?? mainTime });
    else if (entry && !Number.isNaN(new Date(entry).getTime())) out.push({ day: toDateInputValue(entry), time: mainTime });
  }
  const seen = new Set<string>();
  return out
    .filter((o) => !seen.has(`${o.day} ${o.time}`) && seen.add(`${o.day} ${o.time}`))
    .sort((a, b) => `${a.day} ${a.time}`.localeCompare(`${b.day} ${b.time}`));
}

/** Every day an event runs on, as sorted unique "YYYY-MM-DD". */
export function eventDays(event: MultiDayEvent): string[] {
  return [...new Set(eventOccurrences(event).map((o) => o.day))];
}

/** "19:00" → "7:00 PM". */
function formatClock(hhmm: string): string {
  if (!hhmm) return "";
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

const dayDate = (day: string) => new Date(`${day}T12:00:00+05:30`);
const shortDay = (day: string) =>
  dayDate(day).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

function joinList(parts: string[]): string {
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} & ${parts[parts.length - 1]}`;
}

/** The dates on their own: "14 Dec 2026", or "14, 15 & 16 Dec 2026"
 *  (or "30 Dec 2026 & 2 Jan 2027" across months). */
export function formatEventDates(event: MultiDayEvent): string {
  const days = eventDays(event);
  if (days.length <= 1) return formatEventDate(event.date);
  const sameMonth = days.every((d) => d.slice(0, 7) === days[0].slice(0, 7));
  if (!sameMonth) return joinList(days.map((d) => formatEventDate(dayDate(d).toISOString())));
  const monthYear = dayDate(days[0]).toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
  return `${joinList(days.map((d) => String(Number(d.slice(8)))))} ${monthYear}`;
}

/** Dates and time together: "14 Dec 2026 · 7:00 PM", "14, 15 & 16 Dec 2026 ·
 *  7:00 PM" when every day starts at the same time, or "14 Dec 7:00 PM,
 *  15 Dec 6:30 PM & 16 Dec 7:00 PM" when the times differ. */
export function formatEventSchedule(event: MultiDayEvent): string {
  const occ = eventOccurrences(event);
  if (occ.length <= 1 || occ.every((o) => o.time === occ[0].time)) {
    return [formatEventDates(event), formatClock(occ[0]?.time ?? "")].filter(Boolean).join(" · ");
  }
  return joinList(occ.map((o) => [shortDay(o.day), formatClock(o.time)].filter(Boolean).join(" ")));
}

/** The next time the event runs (or its last, once it's all past). */
export function nextOccurrence(event: MultiDayEvent): EventOccurrence | null {
  const occ = eventOccurrences(event);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  return occ.find((o) => o.day >= today) ?? occ[occ.length - 1] ?? null;
}

/** For the Home "Upcoming" card: "Today", "Tomorrow" or "14 Dec" for a
 *  one-day event; every day for a multi-day one, "14 & 15 Dec" (or
 *  "30 Dec & 2 Jan" across months). */
export function formatEventWhenMulti(event: MultiDayEvent): string {
  const days = eventDays(event);
  if (days.length <= 1) return formatEventWhen(event.date);
  const sameMonth = days.every((d) => d.slice(0, 7) === days[0].slice(0, 7));
  if (!sameMonth) return joinList(days.map(shortDay));
  const month = dayDate(days[0]).toLocaleDateString("en-IN", { month: "short", timeZone: "Asia/Kolkata" });
  return `${joinList(days.map((d) => String(Number(d.slice(8)))))} ${month}`;
}

/** Time of the next day the event runs, e.g. "7:00 PM", for the Home card. */
export function formatNextTime(event: MultiDayEvent): string {
  const next = nextOccurrence(event);
  return next?.time ? formatClock(next.time) : formatEventTime(event.start_time);
}

/** The last day an event runs, as a date string, e.g. to decide it's over. */
export function eventLastDay(event: MultiDayEvent): string {
  const days = eventDays(event);
  return days.length > 1 ? `${days[days.length - 1]}T23:59:59+05:30` : event.date;
}
