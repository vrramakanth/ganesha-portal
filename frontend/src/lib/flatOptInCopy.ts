import type { EventRecord } from "@/lib/types";

/** Wording for a Flat Opt-in event (flats say yes, visitors go door to door).
 *  Nothing here is tied to a particular festival: the organiser writes the
 *  question, the kids question and the tips on the event itself (Volunteer →
 *  Events → Edit). A blank question or tips fall back to neutral wording; a
 *  blank kids question means kids aren't asked about at all. */
export type FlatOptInCopy = {
  /** The yes/no question on the form. */
  question: string;
  /** Label for the "how many kids from your flat" box, or null when the
   *  organiser didn't ask: then residents only say whether they're taking part. */
  kidsLabel: string | null;
  /** Tips printed on the route sheet, one per line. */
  tips: string[];
};

export const DEFAULT_OPTIN_QUESTION = "Is your flat taking part?";
export const DEFAULT_OPTIN_TIPS = [
  "🚪 Visit only the houses listed here, they're expecting you.",
  "🙏 Say hello and don't forget a big thank you.",
  "👨‍👩‍👧 Little ones go with a grown-up. Stay together, stay safe.",
  "✅ Tick each house as you go.",
];

export function flatOptInCopy(event: Pick<EventRecord, "optin_question" | "optin_kids_question" | "optin_tips">): FlatOptInCopy {
  const tips = String(event.optin_tips ?? "")
    .split("\n")
    .map((t) => t.trim())
    .filter(Boolean);
  return {
    question: String(event.optin_question ?? "").trim() || DEFAULT_OPTIN_QUESTION,
    kidsLabel: String(event.optin_kids_question ?? "").trim() || null,
    tips: tips.length ? tips : DEFAULT_OPTIN_TIPS,
  };
}
