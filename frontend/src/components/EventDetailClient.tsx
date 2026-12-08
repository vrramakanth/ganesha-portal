"use client";

import EventFeedback from "@/components/EventFeedback";
import MagicMomentsButton from "@/components/MagicMomentsButton";
import { splitMagicMoments } from "@/lib/magicMoments";
import KidsStallForm from "@/components/KidsStallForm";
import { eventBanner, feedbackChips } from "@/lib/eventBanner";
import { eventCardTheme } from "@/lib/eventTheme";
import { HUB_URL } from "@/lib/hub";
import { isUnlisted } from "@/lib/events";
import FlatOptIn from "@/components/FlatOptIn";
import Link from "next/link";
import LinkifiedText from "@/components/LinkifiedText";
import { useEffect, useRef, useState } from "react";
import { api, ApiClientError } from "@/lib/api";
import { useAsync } from "@/lib/useAsync";
import { useFestivalConfig } from "@/lib/FestivalConfigContext";
import { useResidentProfile } from "@/lib/useResidentProfile";
import { eventLastDay, formatEventSchedule } from "@/lib/date";
import { eventSubCategories } from "@/lib/culturalSubCategories";
import { fileToBase64 } from "@/lib/file";
import { mealName, mealNameLower, mealDeadlineLabel } from "@/lib/meal";
import { trackEvent } from "@/lib/track";
import { contentRequestId, newRequestId } from "@/lib/requestId";
import { clearPending, isRetryable, loadPending, storePending } from "@/lib/pendingSave";
import type { EventRecord, EventRegistration, FestivalInfo } from "@/lib/types";
import BlockSelect from "@/components/BlockSelect";
import FlatInput from "@/components/FlatInput";
import MobileInput from "@/components/MobileInput";
import PageHeader from "@/components/PageHeader";
import LoadingIndicator from "@/components/LoadingIndicator";

const MAX_SONG_BYTES = 10 * 1024 * 1024; // 10MB — comfortably covers a full song at typical MP3 bitrates

type Song = { base64: string; mimeType: string; name: string };

type Performance = {
  key: string;
  subCategory: string;
  comments: string;
  song: Song | null;
  songError: string | null;
};

function newPerformance(): Performance {
  return { key: Math.random().toString(36).slice(2), subCategory: "", comments: "", song: null, songError: null };
}

/** A deliberately anonymous "are you coming" reaction — no mobile, no
 *  form, one tap. Kept separate from the full Registration form below,
 *  which stays for events that actually need structured signup (Cultural
 *  performances, capacity limits, etc). Remembered per-browser via
 *  localStorage so a returning visitor sees their own answer instead of
 *  the buttons again — best-effort only; a cleared/private browser just
 *  shows the buttons again, which is a fine fallback for a low-stakes tally. */
type RsvpPayload = { response: "YES" | "NO"; requestId: string };

function RsvpSection({ event }: { event: EventRecord }) {
  const storageKey = `gw_rsvp_${event.event_id}`;
  const [loaded, setLoaded] = useState(false);
  const [choice, setChoice] = useState<"YES" | "NO" | null>(null);
  const [submitting, setSubmitting] = useState<"YES" | "NO" | null>(null);
  const [rsvpError, setRsvpError] = useState<string | null>(null);
  // A tap the server hasn't confirmed yet is kept on the phone and sent again
  // (with the same id, so it can't count twice) until it lands.
  const [pending, setPending] = useState<RsvpPayload | null>(null);
  const [retries, setRetries] = useState(0);
  const sending = useRef(false);

  async function send(payload: RsvpPayload): Promise<void> {
    if (sending.current) return;
    sending.current = true;
    try {
      await api.events.rsvp(event.event_id, payload.response, payload.requestId);
      clearPending("rsvp", event.event_id);
      setPending(null);
      setChoice(payload.response);
      try {
        window.localStorage.setItem(storageKey, payload.response);
      } catch {
        // best-effort only
      }
    } catch (err) {
      const status = err instanceof ApiClientError ? err.status : null;
      if (isRetryable(status)) {
        setPending(payload);
      } else {
        clearPending("rsvp", event.event_id);
        setPending(null);
        setRsvpError(err instanceof ApiClientError ? err.message : "Could not save your response. Please try again.");
      }
    } finally {
      sending.current = false;
    }
  }

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(storageKey);
      if (saved === "YES" || saved === "NO") setChoice(saved);
    } catch {
      // localStorage can throw in private browsing — just show the buttons
    }
    const left = loadPending<RsvpPayload>("rsvp", event.event_id);
    if (left) {
      setPending(left.payload);
      void send(left.payload);
    }
    setLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!pending || retries >= 12) return;
    const timer = setTimeout(() => {
      setRetries((n) => n + 1);
      void send(pending);
    }, 20_000);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, retries]);

  async function respond(response: "YES" | "NO") {
    setRsvpError(null);
    setSubmitting(response);
    const payload: RsvpPayload = { response, requestId: newRequestId() };
    storePending("rsvp", event.event_id, payload);
    setRetries(0);
    try {
      await send(payload);
    } finally {
      setSubmitting(null);
    }
  }

  if (!loaded) return null;

  return (
    <div className="rounded-xl border border-border bg-card p-4 space-y-3">
      <p className="text-sm font-semibold">Are you coming?</p>
      {pending && !choice ? (
        <div className="space-y-1 text-sm">
          <p className="font-semibold text-amber-800">Your answer is saved on this phone.</p>
          <p className="text-muted">
            The server is slow right now, so it hasn&apos;t been counted yet. We&apos;ll keep sending it. Keep this page
            open, or come back to it later.{" "}
            <button
              type="button"
              onClick={() => {
                setRetries(0);
                void send(pending);
              }}
              className="font-semibold text-maroon underline"
            >
              Try again now
            </button>
          </p>
        </div>
      ) : choice ? (
        <p className="text-sm text-muted">
          {choice === "YES" ? "✅ You said you're coming — see you there!" : "You said you can't make it this time."}{" "}
          <button type="button" onClick={() => setChoice(null)} className="font-semibold text-maroon underline">
            Change response
          </button>
        </p>
      ) : (
        <div className="flex gap-2">
          <button
            type="button"
            disabled={submitting !== null}
            onClick={() => respond("YES")}
            className="flex-1 rounded-xl bg-saffron py-3 text-sm font-semibold text-on-saffron disabled:opacity-60 active:bg-saffron-dark transition-colors"
          >
            {submitting === "YES" ? "…" : "✅ Yes, I'm coming!"}
          </button>
          <button
            type="button"
            disabled={submitting !== null}
            onClick={() => respond("NO")}
            className="flex-1 rounded-xl border border-border py-3 text-sm font-semibold text-foreground disabled:opacity-60"
          >
            {submitting === "NO" ? "…" : "Can't make it"}
          </button>
        </div>
      )}
      {rsvpError && <p className="text-xs text-red-600">{rsvpError}</p>}
      <p className="text-xs text-muted">Just one tap, no sign-up needed.</p>
    </div>
  );
}

/** A "Dinner"-category event is a shared meal: its sign-up is the household
 *  meal registration (adults, children, guests), not a one-tap RSVP, so the
 *  event's own address can be shared and lead straight to it. */
function MealSignupCard({ festival }: { festival: FestivalInfo | null }) {
  const name = mealName(festival);
  const deadline = mealDeadlineLabel(festival);
  const adult = Number(festival?.meal_adult_price || "200");
  const child = Number(festival?.meal_child_price || "100");
  return (
    <div className="space-y-2 rounded-xl border border-border bg-card p-4">
      <p className="text-sm font-semibold">Register for {mealNameLower(festival)}</p>
      <p className="text-sm text-muted">
        {festival?.meal_pricing_mode === "everyone_paid"
          ? `₹${adult}/adult, ₹${child}/child.`
          : `Free for residents and their families. Guests are welcome at ₹${adult}/adult, ₹${child}/child.`}
        {deadline ? ` Register by ${deadline}.` : ""}
      </p>
      <Link
        href="/community-dinner"
        onClick={() => trackEvent("meal_register_click")}
        className="block w-full rounded-xl bg-maroon py-3 text-center text-sm font-semibold text-white active:bg-maroon-dark transition-colors"
      >
        Register for {name} →
      </Link>
    </div>
  );
}

type SubmitOutcome =
  | { performance: Performance; registration: EventRegistration; error?: undefined }
  | { performance: Performance; registration?: undefined; error: string };

export default function EventDetailClient({ eventId }: { eventId: string }) {
  const { data: events, loading, error } = useAsync(() => api.events.list(), []);
  const { festival: festivalInfo, modules } = useFestivalConfig();
  const wrappedUp = festivalInfo?.festival_wrapped_up === "true";
  const event = (events ?? []).find((e) => e.event_id === eventId);
  const { profile, saveProfile, loaded } = useResidentProfile();

  const [participantName, setParticipantName] = useState("");
  const [participantAge, setParticipantAge] = useState("");
  const [mobile, setMobile] = useState("");
  const [block, setBlock] = useState("");
  const [flatNumber, setFlatNumber] = useState("");
  // A resident nominating for more than one performance type in the same
  // Cultural event (e.g. both Dance and Vocal) fills in their shared
  // details once, then adds a block per performance — each becomes its
  // own registration on submit, same as registering separately would,
  // just without re-typing name/mobile/block/flat each time.
  const [performances, setPerformances] = useState<Performance[]>([newPerformance()]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [outcomes, setOutcomes] = useState<SubmitOutcome[] | null>(null);

  // One-time hydration from the saved profile once it loads — see Donate
  // page for why: without this, fields || profile.x can never be cleared
  // to empty, since "" is falsy and falls straight back to the saved value.
  useEffect(() => {
    if (!loaded) return;
    setParticipantName((prev) => prev || profile.name);
    setMobile((prev) => prev || profile.mobile);
    setBlock((prev) => prev || profile.block);
    setFlatNumber((prev) => prev || profile.flatNumber);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded]);

  if (loading) return <LoadingIndicator label="Loading event…" className="px-5 pt-8" />;
  if (error) return <p className="px-5 pt-8 text-sm text-red-600">{error}</p>;
  if (!event) return <p className="px-5 pt-8 text-sm text-muted">Event not found.</p>;

  const fields = { participantName, mobile, block, flatNumber };

  const canRegister = event.status === "OPEN" && Number(event.fee || 0) === 0 && !wrappedUp;
  const isCultural = event.category === "Cultural";
  const description = splitMagicMoments(event.description ?? "");
  const banner = eventBanner(event);
  const look = eventCardTheme(event);
  // The organiser's own picture for this event (the same one used on its link
  // card). Events that only get a picture from the older name-based look don't show it.
  const picture = /^(\/[A-Za-z0-9_\-./]+|https:\/\/\S+)$/.test((event.look_image ?? "").trim()) ? (event.look_image ?? "").trim() : null;

  function updatePerformance(key: string, patch: Partial<Performance>) {
    setPerformances((prev) => prev.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  }

  function addPerformance() {
    setPerformances((prev) => [...prev, newPerformance()]);
  }

  function removePerformance(key: string) {
    setPerformances((prev) => (prev.length > 1 ? prev.filter((p) => p.key !== key) : prev));
  }

  async function handleSongFile(key: string, file: File | undefined) {
    updatePerformance(key, { songError: null });
    if (!file) return;
    if (!/\.mp3$/i.test(file.name) && file.type !== "audio/mpeg") {
      updatePerformance(key, { songError: "Please choose an MP3 file." });
      return;
    }
    if (file.size > MAX_SONG_BYTES) {
      updatePerformance(key, { songError: "Song file is too large — please keep it under 10MB." });
      return;
    }
    const base64 = await fileToBase64(file);
    updatePerformance(key, { song: { base64, mimeType: file.type || "audio/mpeg", name: file.name } });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    if (!/^[6-9]\d{9}$/.test(fields.mobile)) {
      setSubmitError("Enter a valid 10-digit mobile number.");
      return;
    }
    if (isCultural && performances.some((p) => !p.subCategory)) {
      setSubmitError("Pick a performance type for each entry.");
      return;
    }
    setSubmitting(true);
    // Registered one at a time, not in parallel — each nomination should
    // fail independently (e.g. one performance type closes mid-submit)
    // without losing the ones that already succeeded.
    const results: SubmitOutcome[] = [];
    for (const performance of performances) {
      try {
        const registration = await api.events.register({
          eventId,
          participantName: fields.participantName,
          participantAge,
          block: fields.block,
          flatNumber: fields.flatNumber,
          mobile: fields.mobile,
          subCategory: isCultural ? performance.subCategory : undefined,
          song: isCultural ? performance.song?.base64 : undefined,
          songMimeType: isCultural ? performance.song?.mimeType : undefined,
          comments: isCultural ? performance.comments.trim() || undefined : undefined,
          // The same details sent again (after a timeout) are recognised and
          // not stored twice; changing anything makes a new sign-up.
          requestId: contentRequestId({
            eventId,
            name: fields.participantName.trim(),
            mobile: fields.mobile,
            block: fields.block,
            flat: fields.flatNumber,
            subCategory: isCultural ? performance.subCategory : "",
            comments: isCultural ? performance.comments.trim() : "",
            age: participantAge,
            song: isCultural ? performance.song?.name ?? "" : "",
          }),
        });
        results.push({ performance, registration });
      } catch (err) {
        results.push({
          performance,
          error: err instanceof ApiClientError ? err.message : "Something went wrong. Please try again.",
        });
      }
    }
    saveProfile({ name: fields.participantName, mobile: fields.mobile, block: fields.block, flatNumber: fields.flatNumber });
    setOutcomes(results);
    setSubmitting(false);
  }

  if (outcomes) {
    const succeeded = outcomes.filter(
      (o): o is Extract<SubmitOutcome, { registration: EventRegistration }> => o.registration !== undefined
    );
    const failed = outcomes.filter((o): o is Extract<SubmitOutcome, { error: string }> => o.error !== undefined);
    return (
      <div className="flex flex-col gap-6 px-5 pt-8 items-center text-center">
        <PageHeader
          title={succeeded.length > 0 ? "Nomination submitted!" : "Something went wrong"}
          subtitle={event.name}
          backHref={isUnlisted(event) ? HUB_URL : "/events"}
          backLabel={isUnlisted(event) ? "← Namma Habba" : "← Events"}
        />
        {succeeded.length > 0 && (
          <p className="text-sm text-muted">
            A volunteer will review it shortly — check My Stuff for updates.
          </p>
        )}
        <div className="w-full space-y-2">
          {succeeded.map((o, i) => (
            <div key={o.registration.registration_id} className="rounded-xl border border-border bg-card p-3 text-left">
              <p className="text-sm font-semibold">
                {o.performance.subCategory || `Entry ${i + 1}`}
              </p>
              <p className="text-xs text-muted">Registration ID: {o.registration.registration_id}</p>
            </div>
          ))}
          {failed.map((o, i) => (
            <div key={i} className="rounded-xl border border-red-200 bg-red-50 p-3 text-left">
              <p className="text-sm font-semibold text-red-700">{o.performance.subCategory || "Entry"} — not submitted</p>
              <p className="text-xs text-red-600">{o.error}</p>
            </div>
          ))}
        </div>
        {isCultural && succeeded.length > 0 && (
          <p className="text-sm text-muted">
            Need to add or change a song? You can do that from My Stuff any time before the event.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6 px-5 pt-8">
      <PageHeader
        title={event.name}
        subtitle={`${formatEventSchedule(event)} · ${event.location}`}
        // An unlisted event isn't in the Events list; it's reached from the hub, so back goes there.
        backHref={isUnlisted(event) ? HUB_URL : "/events"}
        backLabel={isUnlisted(event) ? "← Namma Habba" : "← Events"}
      />
      {picture && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={picture} alt={event.name} className="w-full rounded-2xl border border-border" />
      )}
      {banner && (
        <div
          className="rounded-2xl bg-maroon p-4 text-white shadow-sm"
          style={look ? { backgroundColor: look.primary } : undefined}
        >
          {banner.title && (
            <p
              className="text-xs font-bold uppercase tracking-wide"
              style={{ color: look?.accent ?? "#ffd23f" }}
            >
              {banner.title}
            </p>
          )}
          {banner.headline && <p className="mt-1.5 text-base font-bold leading-snug">{banner.headline}</p>}
          {banner.line && <p className="mt-1.5 text-sm text-white/90">{banner.line}</p>}
        </div>
      )}
      {description.text &&
        (banner ? (
          <details className="rounded-xl border border-border bg-card p-3 text-sm">
            <summary className="cursor-pointer text-xs font-semibold">Read the full details</summary>
            <p className="mt-2 text-sm text-muted whitespace-pre-line">
              <LinkifiedText text={description.text} />
            </p>
          </details>
        ) : (
          <p className="text-sm text-muted whitespace-pre-line">
            <LinkifiedText text={description.text} />
          </p>
        ))}
      {description.url && <MagicMomentsButton url={description.url} label="Memories" />}

      {wrappedUp ? (
        <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted">
          This event has ended. Thank you for celebrating with us! 🙏
        </p>
      ) : (
        event.status !== "CANCELLED" &&
        event.status !== "COMPLETED" &&
        (event.category === "Flat Opt-in" ? (
          <FlatOptIn event={event} open={event.status === "OPEN"} />
        ) : event.category === "Kids Stall" ? (
          event.status === "CLOSED" || event.status === "FULL" ? (
            <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted">
              {event.status === "FULL"
                ? "🎈 All stall spots are taken. Thank you for the great response!"
                : "🎈 Stall sign-ups are closed. Thank you to everyone who took part!"}
            </p>
          ) : (
            <section className="space-y-3">
              <h2 className="text-lg font-bold">Register for a stall</h2>
              <KidsStallForm eventId={event.event_id} open={event.status === "OPEN"} description={event.description} />
            </section>
          )
        ) : event.category === "Dinner" && modules.meal ? (
          <MealSignupCard festival={festivalInfo} />
        ) : (
          <RsvpSection event={event} />
        ))
      )}

      {(event.category === "Flat Opt-in" || event.category === "Kids Stall") && (
        <EventFeedback eventName={event.name} eventDate={eventLastDay(event)} chips={feedbackChips(event)} />
      )}

      {isCultural && !canRegister && (
        <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted">
          {event.status !== "OPEN"
            ? "Registration is not currently open for this event."
            : "Registration for paid events is coming soon."}
        </p>
      )}

      {isCultural && canRegister && (
        <>
          <div className="space-y-1 border-t border-border pt-4">
            <p className="text-sm font-semibold">Want to register formally?</p>
            <p className="text-xs text-muted">Needed to nominate a performance — separate from the quick RSVP above.</p>
          </div>
          <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Participant Name</label>
            <input
              required
              value={fields.participantName}
              onChange={(e) => setParticipantName(e.target.value)}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              className="w-full rounded-lg border border-border bg-card px-3 py-3 text-sm"
            />
          </div>

          {isCultural &&
            performances.map((performance, i) => (
              <div key={performance.key} className="space-y-4 rounded-xl border border-border p-3">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-muted uppercase tracking-wide">
                    Performance {i + 1}
                  </p>
                  {performances.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removePerformance(performance.key)}
                      className="text-xs font-semibold text-red-600"
                    >
                      Remove
                    </button>
                  )}
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Performance Type</label>
                  <select
                    required
                    value={performance.subCategory}
                    onChange={(e) => updatePerformance(performance.key, { subCategory: e.target.value })}
                    className="w-full rounded-lg border border-border bg-card px-3 py-3 text-sm"
                  >
                    <option value="" disabled>
                      Choose one
                    </option>
                    {eventSubCategories(event.sub_categories).map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Comments</label>
                  <textarea
                    value={performance.comments}
                    onChange={(e) => updatePerformance(performance.key, { comments: e.target.value })}
                    rows={3}
                    className="w-full rounded-lg border border-border bg-card px-3 py-3 text-sm"
                  />
                  <p className="text-xs text-muted">Add any details about your performance that you&apos;d like to share.</p>
                </div>
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">Song (MP3, optional)</label>
                  <input
                    type="file"
                    accept="audio/mpeg,.mp3"
                    onChange={(e) => handleSongFile(performance.key, e.target.files?.[0])}
                    className="block w-full text-sm"
                  />
                  {performance.songError && <p className="text-xs text-red-600">{performance.songError}</p>}
                  <p className="text-xs text-muted">Not ready yet? You can add or change this later from My Stuff.</p>
                </div>
              </div>
            ))}
          {isCultural && (
            <button
              type="button"
              onClick={addPerformance}
              className="w-full rounded-xl border border-dashed border-border py-3 text-center text-sm font-semibold text-maroon"
            >
              + Add Another Performance
            </button>
          )}

          {(event.age_group || isCultural) && (
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Age</label>
              <input
                value={participantAge}
                onChange={(e) => setParticipantAge(e.target.value)}
                className="w-full rounded-lg border border-border bg-card px-3 py-3 text-sm"
              />
              {isCultural && <p className="text-xs text-muted">For adults, enter 18+</p>}
            </div>
          )}
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Mobile</label>
            <MobileInput value={fields.mobile} onChange={setMobile} />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Block</label>
            <BlockSelect value={fields.block} onChange={setBlock} />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Flat (3-digit number only)</label>
            <FlatInput value={fields.flatNumber} onChange={setFlatNumber} />
          </div>

          {submitError && <p className="text-sm text-red-600">{submitError}</p>}

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-xl bg-saffron py-4 text-center text-sm font-semibold text-on-saffron disabled:opacity-60 active:bg-saffron-dark transition-colors"
          >
            {submitting
              ? "Registering…"
              : performances.length > 1
                ? `Register ${performances.length} Performances`
                : "Register"}
          </button>
          </form>
        </>
      )}

      {/* An unlisted event isn't reachable from Home's Admin Login without
          first hunting for it, so give its organisers a way in from here:
          straight to this event's nominations where it takes sign-ups, else
          to the Events list. The volunteer area asks for sign-in as usual. */}
      {isUnlisted(event) && (
        <Link
          href={
            event.category === "Kids Stall" || isCultural
              ? `/volunteer/events/registrations?event=${encodeURIComponent(event.event_id)}`
              : "/volunteer/events"
          }
          className="mx-auto pb-4 text-xs font-medium text-muted"
        >
          Admin login
        </Link>
      )}
    </div>
  );
}
