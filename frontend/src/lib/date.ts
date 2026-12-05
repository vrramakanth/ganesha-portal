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

/** Every day an event runs on, as sorted "YYYY-MM-DD" (India time): its main
 *  date plus any extra days in `more_dates` (comma-separated). An extra day
 *  may come back from Sheets as a full timestamp, which is read the same
 *  way as the main date. */
export function eventDays(event: { date: string; more_dates?: string }): string[] {
  const all = [event.date, ...String(event.more_dates ?? "").split(",")]
    .map((d) => d.trim())
    .filter((d) => d && !Number.isNaN(new Date(d).getTime()))
    .map(toDateInputValue);
  return [...new Set(all)].sort();
}

/** "14 Dec 2026", or for a multi-day event "14, 15 & 18 Dec 2026"
 *  (or "30 Dec 2026 & 2 Jan 2027" across months). */
export function formatEventDates(event: { date: string; more_dates?: string }): string {
  const days = eventDays(event);
  if (days.length <= 1) return formatEventDate(event.date);
  const join = (parts: string[]) =>
    parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} & ${parts[parts.length - 1]}`;
  const sameMonth = days.every((d) => d.slice(0, 7) === days[0].slice(0, 7));
  if (!sameMonth) return join(days.map((d) => formatEventDate(`${d}T12:00:00+05:30`)));
  const monthYear = new Date(`${days[0]}T12:00:00+05:30`).toLocaleDateString("en-IN", {
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });
  return `${join(days.map((d) => String(Number(d.slice(8)))))} ${monthYear}`;
}

/** For the Home "Upcoming" card: the next day the event runs ("Today",
 *  "Tomorrow", "14 Dec"), plus how many days it runs when it's more than one. */
export function formatEventWhenMulti(event: { date: string; more_dates?: string }): string {
  const days = eventDays(event);
  if (days.length <= 1) return formatEventWhen(event.date);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const next = days.find((d) => d >= today) ?? days[days.length - 1];
  return `${formatEventWhen(`${next}T12:00:00+05:30`)} · ${days.length} days`;
}

/** The last day an event runs, as a date string, e.g. to decide it's over. */
export function eventLastDay(event: { date: string; more_dates?: string }): string {
  const days = eventDays(event);
  return days.length > 1 ? `${days[days.length - 1]}T23:59:59+05:30` : event.date;
}
