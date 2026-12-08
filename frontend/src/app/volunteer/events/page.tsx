"use client";

import { imageLoads, NOT_A_PICTURE_MESSAGE } from "@/lib/imageCheck";
import { isUnlisted } from "@/lib/events";
import { useState } from "react";
import Link from "next/link";
import { api, ApiClientError } from "@/lib/api";
import { useAsync } from "@/lib/useAsync";
import { useVolunteerAuth } from "@/lib/VolunteerAuthContext";
import { useFestivalConfig } from "@/lib/FestivalConfigContext";
import { eventOccurrences, formatEventSchedule, toDateInputValue, toTimeInputValue } from "@/lib/date";
import { CULTURAL_SUB_CATEGORIES, parseSubCategories } from "@/lib/culturalSubCategories";
import { DEFAULT_OPTIN_QUESTION, DEFAULT_OPTIN_TIPS } from "@/lib/flatOptInCopy";
import type { EventRecord } from "@/lib/types";
import PageHeader from "@/components/PageHeader";
import StatusBadge, { type BadgeTone } from "@/components/StatusBadge";
import LoadingIndicator from "@/components/LoadingIndicator";

const STATUS_TONE: Record<string, BadgeTone> = {
  OPEN: "success",
  FULL: "warning",
  DRAFT: "neutral",
  CLOSED: "neutral",
  CANCELLED: "danger",
  COMPLETED: "info",
};

const CATEGORIES = ["General", "Dinner", "Kids", "Cultural", "Sports", "Flat Opt-in", "Kids Stall"];

/** A one-line hook per category so the broadcast reads like an invitation
 *  from the community, not a calendar entry — the volunteer never has to
 *  write this by hand. Falls back to the General line for anything else
 *  (including categories added later). */
const CATEGORY_INTRO: Record<string, string> = {
  Dinner: "Come hungry, come together — a community feast awaits! 🍽️",
  Kids: "Fun, games, and giggles for our little ones — don't miss it! 🎈",
  Cultural: "An evening of music, dance, and community spirit! 🎶",
  Sports: "Game on! Come cheer, compete, and have a blast. 🏆",
  "Kids Stall": "Calling all young entrepreneurs — set up your very own stall! 🎈",
  "Flat Opt-in": "Is your flat joining in? Tell us — it only takes a tap!",
  General: "Let's celebrate together as one community family! 🎉",
};

/** The numberless wa.me form opens WhatsApp's own chat picker instead of a
 *  specific contact — the volunteer picks the Community broadcast/group
 *  themselves and sends it. Built fresh from the event's own fields each
 *  time, so this works on old events too, not just ones published after
 *  this button existed. */
function buildWhatsAppShareUrl(event: EventRecord, festivalName: string): string {
  const link = typeof window !== "undefined" ? `${window.location.origin}/events/${event.event_id}` : "";
  // A per-event override beats the category default — e.g. a Cultural
  // event that's specifically a devotional bhajan, not dance or
  // instruments, where the generic line would be actively misleading.
  const intro = event.whatsapp_intro?.trim() || CATEGORY_INTRO[event.category] || CATEGORY_INTRO.General;
  // Matches what the linked page actually offers: Cultural events have a
  // formal nomination form, everything else is just the one-tap RSVP.
  const cta =
    event.category === "Cultural" ? "Details & nominate your performance" : "Details & RSVP — just one tap!";
  const text = `🎊 *${event.name}*${festivalName ? ` — ${festivalName}` : ""}\n\n${intro}\n\n🗓️ ${formatEventSchedule(event)}\n📍 ${event.location}\n\n${cta}: ${link}`;
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

type EventFormValues = {
  name: string;
  description: string;
  date: string;
  moreDates: string[];
  startTime: string;
  location: string;
  category: string;
  capacity: string;
  subCategories: string[];
  whatsappIntro: string;
  optinQuestion: string;
  optinKidsQuestion: string;
  optinKidDetails: boolean;
  optinTips: string;
  unlisted: boolean;
  lookPrimary: string;
  lookAccent: string;
  lookDecor: string;
  lookImage: string;
  bannerTitle: string;
  bannerHeadline: string;
  bannerLine: string;
  feedbackChips: string;
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const LOOK_PRESETS = ["#1457c9", "#c8102e", "#2e8b57", "#7a4dd8", "#1b1026", "#d99a00"];

/** A colour as typed text (blank = the festival's own), with a swatch and a few ready colours. */
function ColourField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className="space-y-1">
      <label className="text-[11px] font-semibold text-muted uppercase tracking-wide">{label}</label>
      <div className="flex items-center gap-2">
        <span
          className="h-8 w-8 shrink-0 rounded-lg border border-border"
          style={HEX.test(value) ? { backgroundColor: value } : undefined}
          aria-hidden="true"
        />
        <input
          value={value}
          onChange={(e) => onChange(e.target.value.trim())}
          placeholder="#1457c9, blank = default"
          maxLength={7}
          className="w-full rounded-lg border border-border px-3 py-2 text-sm"
        />
      </div>
      <div className="flex flex-wrap gap-1.5">
        {LOOK_PRESETS.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => onChange(c)}
            aria-label={`Use ${c}`}
            className="h-6 w-6 rounded-full border border-border"
            style={{ backgroundColor: c }}
          />
        ))}
      </div>
    </div>
  );
}

/** Shared by "+ New Event" and "Edit" — keyed by the parent on the event's
 *  id (or "new") so switching which event is being edited remounts this
 *  with fresh initial state instead of carrying over the previous form's. */
function EventForm({
  event,
  onSubmit,
  onCancel,
  submitting,
  error,
}: {
  event: EventRecord | null;
  onSubmit: (values: EventFormValues) => void;
  onCancel: () => void;
  submitting: boolean;
  error: string | null;
}) {
  const [category, setCategory] = useState(event?.category ?? "General");
  const [lookPrimary, setLookPrimary] = useState(event?.look_primary ?? "");
  const [lookAccent, setLookAccent] = useState(event?.look_accent ?? "");
  const [subCategories, setSubCategories] = useState<string[]>(parseSubCategories(event?.sub_categories));
  const isCultural = category === "Cultural";
  const isFlatOptIn = category === "Flat Opt-in";
  // Extra days for an event that runs on more than one date (e.g. carols over
  // three evenings), each with its own start time. The first date and time
  // fields stay the main ones.
  const [moreDates, setMoreDates] = useState<{ day: string; time: string }[]>(
    event ? eventOccurrences({ date: "", start_time: event.start_time, more_dates: event.more_dates }) : []
  );
  const setMoreDate = (i: number, patch: Partial<{ day: string; time: string }>) =>
    setMoreDates((prev) => prev.map((x, j) => (j === i ? { ...x, ...patch } : x)));

  function toggleSubCategory(c: string) {
    setSubCategories((prev) => (prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]));
  }

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    onSubmit({
      name: String(form.get("name")),
      description: String(form.get("description") || ""),
      date: String(form.get("date")),
      moreDates: moreDates.filter((d) => d.day).map((d) => (d.time ? `${d.day} ${d.time}` : d.day)),
      startTime: String(form.get("startTime")),
      location: String(form.get("location")),
      category,
      capacity: String(form.get("capacity") || ""),
      subCategories,
      whatsappIntro: String(form.get("whatsappIntro") || ""),
      optinQuestion: String(form.get("optinQuestion") || ""),
      optinKidsQuestion: String(form.get("optinKidsQuestion") || ""),
      optinKidDetails: form.get("optinKidDetails") === "on",
      optinTips: String(form.get("optinTips") || ""),
      unlisted: form.get("unlisted") === "on",
      lookPrimary,
      lookAccent,
      lookDecor: String(form.get("lookDecor") || ""),
      lookImage: String(form.get("lookImage") || "").trim(),
      bannerTitle: String(form.get("bannerTitle") || ""),
      bannerHeadline: String(form.get("bannerHeadline") || ""),
      bannerLine: String(form.get("bannerLine") || ""),
      feedbackChips: String(form.get("feedbackChips") || ""),
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-3 rounded-xl border border-border bg-card p-4">
      <input
        name="name"
        required
        defaultValue={event?.name}
        placeholder="Event name"
        className="w-full rounded-lg border border-border px-3 py-2.5 text-sm"
      />
      <textarea
        name="description"
        defaultValue={event?.description}
        placeholder="Description (optional; paste a YouTube link to show the video)"
        className="w-full rounded-lg border border-border px-3 py-2.5 text-sm"
      />
      <div className="grid grid-cols-2 gap-2">
        <input
          name="date"
          type="date"
          required
          defaultValue={event ? toDateInputValue(event.date) : undefined}
          className="rounded-lg border border-border px-3 py-2.5 text-sm"
        />
        <input
          name="startTime"
          type="time"
          required
          defaultValue={event ? toTimeInputValue(event.start_time) : undefined}
          className="rounded-lg border border-border px-3 py-2.5 text-sm"
        />
      </div>
      {moreDates.map((d, i) => (
        <div key={i} className="flex gap-2">
          <input
            type="date"
            value={d.day}
            onChange={(e) => setMoreDate(i, { day: e.target.value })}
            aria-label={`Extra date ${i + 1}`}
            className="min-w-0 flex-1 rounded-lg border border-border px-3 py-2.5 text-sm"
          />
          <input
            type="time"
            value={d.time}
            onChange={(e) => setMoreDate(i, { time: e.target.value })}
            aria-label={`Start time on extra date ${i + 1}`}
            className="min-w-0 flex-1 rounded-lg border border-border px-3 py-2.5 text-sm"
          />
          <button
            type="button"
            onClick={() => setMoreDates((prev) => prev.filter((_, j) => j !== i))}
            className="rounded-lg border border-border px-3 text-sm text-muted"
            aria-label="Remove this date"
          >
            ✕
          </button>
        </div>
      ))}
      <button
        type="button"
        onClick={() => setMoreDates((prev) => [...prev, { day: "", time: prev[prev.length - 1]?.time ?? "" }])}
        className="text-sm font-semibold text-maroon"
      >
        + Add another date
      </button>
      <input
        name="location"
        required
        defaultValue={event?.location}
        placeholder="Location"
        className="w-full rounded-lg border border-border px-3 py-2.5 text-sm"
      />
      <div className="grid grid-cols-2 gap-2">
        <select
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="rounded-lg border border-border px-3 py-2.5 text-sm"
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <input
          name="capacity"
          type="number"
          min={0}
          defaultValue={event?.capacity}
          placeholder="Capacity"
          className="rounded-lg border border-border px-3 py-2.5 text-sm"
        />
      </div>

      {isCultural && (
        <div className="space-y-1.5 rounded-lg border border-border p-3">
          <p className="text-xs font-semibold text-muted uppercase tracking-wide">
            Performance types offered
          </p>
          <div className="flex flex-wrap gap-3">
            {CULTURAL_SUB_CATEGORIES.map((c) => (
              <label key={c} className="flex items-center gap-1.5 text-sm">
                <input type="checkbox" checked={subCategories.includes(c)} onChange={() => toggleSubCategory(c)} />
                {c}
              </label>
            ))}
          </div>
        </div>
      )}

      {isFlatOptIn && (
        <div className="space-y-2 rounded-lg border border-border p-3">
          <p className="text-xs font-semibold text-muted uppercase tracking-wide">What residents are asked</p>
          <input
            name="optinQuestion"
            defaultValue={event?.optin_question}
            placeholder={`Question, e.g. "Would you like the carol singers to visit?" (blank: ${DEFAULT_OPTIN_QUESTION})`}
            className="w-full rounded-lg border border-border px-3 py-2.5 text-sm"
          />
          <input
            name="optinKidsQuestion"
            defaultValue={event?.optin_kids_question}
            placeholder='Kids question (optional), e.g. "Kids joining the carol singers". Blank: not asked'
            className="w-full rounded-lg border border-border px-3 py-2.5 text-sm"
          />
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="optinKidDetails"
              defaultChecked={String(event?.optin_kid_details).toUpperCase() === "TRUE"}
              className="mt-0.5"
            />
            <span>
              Ask for each child&apos;s name, age and gender (and a contact number) instead of just a count. Needs the
              kids question above.
            </span>
          </label>
          <textarea
            name="optinTips"
            defaultValue={event?.optin_tips}
            placeholder={`Tips for the printed route, one per line. Blank uses:\n${DEFAULT_OPTIN_TIPS.join("\n")}`}
            rows={4}
            className="w-full rounded-lg border border-border px-3 py-2.5 text-sm"
          />
          <p className="text-xs text-muted">
            Blank question or tips use the general wording shown. Leave the kids question blank to ask only whether
            the flat is taking part.
          </p>
        </div>
      )}

      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-muted uppercase tracking-wide">
          WhatsApp share intro (optional)
        </label>
        <textarea
          name="whatsappIntro"
          defaultValue={event?.whatsapp_intro}
          placeholder={CATEGORY_INTRO[category] ?? CATEGORY_INTRO.General}
          rows={2}
          className="w-full rounded-lg border border-border px-3 py-2.5 text-sm"
        />
        <p className="text-xs text-muted">
          Leave blank to use the default line for {category || "this category"}. Set this when the event needs
          something more specific — e.g. a devotional bhajan rather than the general Cultural line.
        </p>
      </div>

      <details className="rounded-lg border border-border p-3" open={Boolean(event?.look_primary || event?.banner_headline || event?.banner_title)}>
        <summary className="cursor-pointer text-xs font-semibold text-muted uppercase tracking-wide">
          Look and banner (optional)
        </summary>
        <div className="mt-3 space-y-3">
          <p className="text-xs text-muted">
            Give this event its own look on its share card and page. Leave everything blank to use the festival&apos;s.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <ColourField label="Main colour" value={lookPrimary} onChange={setLookPrimary} />
            <ColourField label="Accent colour" value={lookAccent} onChange={setLookAccent} />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-muted uppercase tracking-wide">Decoration on the share card</label>
            <select
              name="lookDecor"
              defaultValue={event?.look_decor ?? ""}
              className="w-full rounded-lg border border-border bg-card px-3 py-2.5 text-sm"
            >
              <option value="">None</option>
              <option value="balloons">Balloons</option>
              <option value="pumpkin">Pumpkins</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-muted uppercase tracking-wide">Share picture (optional)</label>
            <input
              name="lookImage"
              defaultValue={event?.look_image}
              placeholder="/images/my-poster.jpg or https://…  (1200×630 works best)"
              className="w-full rounded-lg border border-border px-3 py-2.5 text-sm"
            />
            <p className="text-xs text-muted">A ready-made picture shown on the WhatsApp link card instead of the colour card.</p>
          </div>
          <div className="space-y-2">
            <p className="text-[11px] font-semibold text-muted uppercase tracking-wide">Banner at the top of the page</p>
            <input
              name="bannerTitle"
              defaultValue={event?.banner_title}
              placeholder="Small title, e.g. Children's Day 2026 : Fiesta Fantasia 2.0"
              className="w-full rounded-lg border border-border px-3 py-2.5 text-sm"
            />
            <input
              name="bannerHeadline"
              defaultValue={event?.banner_headline}
              placeholder="Headline, e.g. Eat, Play, Laugh, Repeat!"
              className="w-full rounded-lg border border-border px-3 py-2.5 text-sm"
            />
            <textarea
              name="bannerLine"
              defaultValue={event?.banner_line}
              rows={3}
              placeholder="One or two lines of detail"
              className="w-full rounded-lg border border-border px-3 py-2.5 text-sm"
            />
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-semibold text-muted uppercase tracking-wide">Feedback choices (optional)</label>
            <input
              name="feedbackChips"
              defaultValue={event?.feedback_chips}
              placeholder="What people can pick as enjoyed, comma-separated: Stalls, Tambola, Food"
              className="w-full rounded-lg border border-border px-3 py-2.5 text-sm"
            />
          </div>
        </div>
      </details>

      <label className="flex items-start gap-2 rounded-lg border border-border p-3 text-sm">
        <input type="checkbox" name="unlisted" defaultChecked={event ? isUnlisted(event) : false} className="mt-0.5" />
        <span>
          <span className="font-semibold">Unlisted</span>
          <span className="block text-xs text-muted">
            Hide from Home and the Events list. The event still opens, and takes sign-ups, at its own link — for an
            event promoted elsewhere, such as the Namma Habba hub.
          </span>
        </span>
      </label>

      {error && <p className="text-sm text-red-600">{error}</p>}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={submitting}
          className="flex-1 rounded-lg bg-maroon py-2.5 text-sm font-semibold text-white disabled:opacity-60"
        >
          {submitting ? "Saving…" : event ? "Save Changes" : "Create as Draft"}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg border border-border px-4 py-2.5 text-sm font-semibold text-foreground"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

export default function VolunteerEventsPage() {
  const { idToken, volunteer } = useVolunteerAuth();
  const { festival } = useFestivalConfig();
  const [refreshKey, setRefreshKey] = useState(0);
  const [showForm, setShowForm] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventRecord | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [actioning, setActioning] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const { data: events, loading, error: loadError } = useAsync(() => api.events.list(), [refreshKey]);
  const canCreate = volunteer?.permissions.includes("Events");

  function openCreateForm() {
    setEditingEvent(null);
    setError(null);
    setShowForm(true);
  }

  function openEditForm(event: EventRecord) {
    setEditingEvent(event);
    setError(null);
    setShowForm(true);
  }

  function closeForm() {
    setShowForm(false);
    setEditingEvent(null);
    setError(null);
  }

  async function handleFormSubmit(values: EventFormValues) {
    setError(null);
    setSubmitting(true);
    try {
      // A picture address that is really a web page (a share link) would show
      // as a broken picture on the event page and the WhatsApp card.
      if (values.lookImage && !(await imageLoads(values.lookImage))) {
        setError(NOT_A_PICTURE_MESSAGE);
        return;
      }
      const payload = {
        name: values.name,
        description: values.description,
        date: values.date,
        moreDates: values.moreDates,
        startTime: values.startTime,
        location: values.location,
        category: values.category,
        capacity: values.capacity ? Number(values.capacity) : undefined,
        subCategories: values.subCategories,
        whatsappIntro: values.whatsappIntro,
        optinQuestion: values.optinQuestion,
        optinKidsQuestion: values.optinKidsQuestion,
        optinKidDetails: values.optinKidDetails,
        optinTips: values.optinTips,
        unlisted: values.unlisted,
        lookPrimary: values.lookPrimary,
        lookAccent: values.lookAccent,
        lookDecor: values.lookDecor,
        lookImage: values.lookImage,
        bannerTitle: values.bannerTitle,
        bannerHeadline: values.bannerHeadline,
        bannerLine: values.bannerLine,
        feedbackChips: values.feedbackChips,
      };
      if (editingEvent) {
        await api.volunteer.updateEvent(idToken as string, editingEvent.event_id, payload);
      } else {
        await api.volunteer.createEvent(idToken as string, { ...payload, status: "DRAFT" });
      }
      closeForm();
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not save event.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleStatusChange(eventId: string, status: string) {
    setActionError(null);
    setActioning(eventId);
    try {
      await api.volunteer.updateEventStatus(idToken as string, eventId, status);
      setRefreshKey((k) => k + 1);
    } catch (err) {
      setActionError(err instanceof ApiClientError ? err.message : "Could not update event.");
    } finally {
      setActioning(null);
    }
  }

  return (
    <div className="flex flex-col gap-6 px-5 pt-8">
      <div className="flex items-start justify-between gap-3">
        <PageHeader title="Events" subtitle="Manage festival events" />
        {canCreate && (
          <button
            onClick={() => (showForm ? closeForm() : openCreateForm())}
            className="shrink-0 rounded-lg bg-saffron px-3 py-2 text-xs font-semibold text-on-saffron active:bg-saffron-dark transition-colors"
          >
            {showForm ? "Cancel" : "+ New Event"}
          </button>
        )}
      </div>

      {canCreate && (
        <Link
          href="/volunteer/events/registrations"
          className="block w-full rounded-xl border border-border py-3 text-center text-sm font-semibold text-maroon"
        >
          Review Nominations
        </Link>
      )}
      {canCreate && (
        <Link
          href="/volunteer/events/summary"
          className="block w-full rounded-xl border border-border py-3 text-center text-sm font-semibold text-maroon"
        >
          📊 Events summary · sign-ups across events
        </Link>
      )}

      {showForm && (
        <EventForm
          key={editingEvent?.event_id ?? "new"}
          event={editingEvent}
          onSubmit={handleFormSubmit}
          onCancel={closeForm}
          submitting={submitting}
          error={error}
        />
      )}

      {loading && <LoadingIndicator label="Loading events…" />}
      {loadError && <p className="text-sm text-red-600">{loadError}</p>}
      {actionError && <p className="text-sm text-red-600">{actionError}</p>}

      <div className="rounded-xl border border-border bg-card divide-y divide-border">
        {(events ?? []).length === 0 && !loading && (
          <p className="px-4 py-3 text-sm text-muted">No events yet.</p>
        )}
        {(events ?? []).map((event) => (
          <div key={event.event_id} className="px-4 py-3 space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold">{event.name}</p>
                <p className="text-xs text-muted">
                  {formatEventSchedule(event)} · {event.location}
                </p>
              </div>
              <StatusBadge label={event.status} tone={STATUS_TONE[event.status] ?? "neutral"} />
              {isUnlisted(event) && <StatusBadge label="UNLISTED" tone="neutral" />}
            </div>
            <div className="flex items-center justify-end gap-2 flex-wrap">
              <Link
                href={`/volunteer/events/registrations?event=${encodeURIComponent(event.event_id)}`}
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-maroon"
              >
                Nominations
              </Link>
              {event.category === "Kids Stall" && (
                <Link
                  href={`/volunteer/events/stalls?event=${encodeURIComponent(event.event_id)}`}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-maroon"
                >
                  Stall list
                </Link>
              )}
              {event.category === "Flat Opt-in" && String(event.optin_kid_details).toUpperCase() === "TRUE" && (
                <Link
                  href={`/volunteer/events/kids?event=${encodeURIComponent(event.event_id)}`}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-maroon"
                >
                  Kids list
                </Link>
              )}
              {canCreate && (
                <button
                  onClick={() => openEditForm(event)}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground"
                >
                  Edit
                </button>
              )}
              {canCreate && (event.status === "DRAFT" || event.status === "CLOSED") && (
                <button
                  disabled={actioning === event.event_id}
                  onClick={() => handleStatusChange(event.event_id, "OPEN")}
                  className="rounded-lg bg-maroon px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                >
                  Publish
                </button>
              )}
              {canCreate && (event.status === "OPEN" || event.status === "FULL") && (
                <button
                  disabled={actioning === event.event_id}
                  onClick={() => handleStatusChange(event.event_id, "CLOSED")}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-foreground disabled:opacity-60"
                >
                  Close
                </button>
              )}
              {canCreate && event.status !== "CANCELLED" && event.status !== "COMPLETED" && (
                <button
                  disabled={actioning === event.event_id}
                  onClick={() => handleStatusChange(event.event_id, "CANCELLED")}
                  className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-red-600 disabled:opacity-60"
                >
                  Cancel
                </button>
              )}
              <a
                href={buildWhatsAppShareUrl(event, festival?.festival_name ?? "")}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-maroon"
              >
                Share
              </a>
              <Link
                href={`/volunteer/events/checkin?event=${event.event_id}`}
                className="rounded-lg border border-border px-3 py-1.5 text-xs font-semibold text-maroon"
              >
                Check-in
              </Link>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
