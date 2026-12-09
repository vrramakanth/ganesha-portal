/** The look of an event's link card (and its list sheet): colours, a
 *  decoration and an optional ready-made picture. An event carries its own look
 *  (set in Admin > Events > "Look and banner"); an event with none set uses the
 *  festival's. The name checks at the bottom are the older way, kept only so
 *  events made before those fields existed keep their look until someone fills
 *  them in. */
export type EventCardTheme = { primary: string; accent: string; decor?: "pumpkin" | "balloons"; image?: string };

/** The fields of an event that decide its look. */
export type EventLook = {
  name: string;
  look_primary?: string;
  look_accent?: string;
  look_decor?: string;
  look_image?: string;
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const DEFAULT_ACCENT = "#ffd23f";

/** The event's own picture address, if it has one and it is a safe address (a
 *  path on this site, or an https link). Set by choosing a picture in the event
 *  form, or pasting an address. It does not depend on the event's colours. */
export function eventPicture(event: { look_image?: string }): string | null {
  const image = (event.look_image ?? "").trim();
  return /^(\/[A-Za-z0-9_\-./]+|https:\/\/\S+)$/.test(image) ? image : null;
}

export function eventCardTheme(event: EventLook): EventCardTheme | null {
  const primary = (event.look_primary ?? "").trim();
  if (HEX.test(primary)) {
    const accent = (event.look_accent ?? "").trim();
    const decor = event.look_decor === "pumpkin" || event.look_decor === "balloons" ? event.look_decor : undefined;
    const image = (event.look_image ?? "").trim();
    return {
      primary,
      accent: HEX.test(accent) ? accent : DEFAULT_ACCENT,
      ...(decor ? { decor } : {}),
      ...(image ? { image } : {}),
    };
  }
  return legacyTheme(event.name);
}

/** Looks from before events carried their own: matched on the name. */
function legacyTheme(eventName: string): EventCardTheme | null {
  if (/halloween/i.test(eventName)) return { primary: "#1b1026", accent: "#ff7a00", decor: "pumpkin" };
  // The apostrophe may be straight (') or the curly one phone keyboards type (’).
  if (/child(?:ren)?['\u2018\u2019`]?s?\s*day|fiesta\s*fantasia/i.test(eventName)) {
    return { primary: "#1457c9", accent: "#ffd23f", decor: "balloons", image: "/images/childrens-day-card.jpg" };
  }
  return null;
}
