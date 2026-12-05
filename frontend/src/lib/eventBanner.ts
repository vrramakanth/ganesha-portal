/** The coloured banner at the top of an event page: a small title, a headline
 *  and a line of detail. Set per event (Admin > Events > "Look and banner");
 *  blank means no banner. The Children's Day check is the older way, kept so
 *  that event shows its banner until its fields are filled in. */
export type EventBanner = { title: string; headline: string; line: string };

export type EventBannerSource = {
  name: string;
  banner_title?: string;
  banner_headline?: string;
  banner_line?: string;
};

export function eventBanner(event: EventBannerSource): EventBanner | null {
  const title = (event.banner_title ?? "").trim();
  const headline = (event.banner_headline ?? "").trim();
  const line = (event.banner_line ?? "").trim();
  if (title || headline || line) return { title, headline, line };
  if (/child(?:ren)?['\u2018\u2019`]?s?\s*day|fiesta\s*fantasia/i.test(event.name)) {
    return {
      title: "Children's Day 2026 : Fiesta Fantasia 2.0",
      headline: "Eat, Play, Laugh, Repeat! A fair planned and run entirely by our kids.",
      line: "Kids under 18 run stalls (games, food, crafts, used books), everyone plays Tambola, and the money raised supports Angels Orphanage, Bangalore. Stall registrations close 12 Nov.",
    };
  }
  return null;
}

/** The choices on the feedback form: the event's own list (comma-separated),
 *  else the stall list for a Kids Stall event, else a general list. */
const STALL_CHIPS = ["The stalls", "Tambola", "Food", "Games", "Arts & crafts", "The kids' energy", "The cause"];
const GENERAL_CHIPS = ["The activities", "Food", "Meeting neighbours", "The organisation", "The vibe"];

export function feedbackChips(event: { category: string; feedback_chips?: string }): string[] {
  const own = (event.feedback_chips ?? "").split(",").map((c) => c.trim()).filter(Boolean);
  if (own.length > 0) return own;
  return event.category === "Kids Stall" ? STALL_CHIPS : GENERAL_CHIPS;
}
