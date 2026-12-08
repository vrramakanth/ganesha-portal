"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { api, ApiClientError } from "@/lib/api";
import { useAsync } from "@/lib/useAsync";
import { useResidentProfile } from "@/lib/useResidentProfile";
import BlockSelect from "@/components/BlockSelect";
import FlatInput from "@/components/FlatInput";
import MobileInput from "@/components/MobileInput";
import { flatOptInCopy } from "@/lib/flatOptInCopy";
import { clearPending, isRetryable, loadPending, storePending } from "@/lib/pendingSave";
import type { EventRecord, FlatChild } from "@/lib/types";

type ChildDraft = { name: string; age: string; gender: string };
const EMPTY_CHILD: ChildDraft = { name: "", age: "", gender: "" };

type FlatPayload = Parameters<typeof api.events.flatSet>[0];
const RETRY_EVERY_MS = 20_000;
const MAX_AUTO_RETRIES = 12;

/** "Is your flat taking part?" for a Flat Opt-in event (e.g. Trick or Treat,
 *  door-to-door carols), in the organiser's own wording for the event (see flatOptInCopy):
 *  block, flat, whether the door is open, and (if the organiser asked) how many kids will join. The flats that said yes are listed
 *  underneath, so children know whose doors to knock on. Answering again for
 *  the same flat just changes the answer. */
export default function FlatOptIn({ event, open }: { event: EventRecord; open: boolean }) {
  const eventId = event.event_id;
  const copy = flatOptInCopy(event);
  const { profile, saveProfile, loaded } = useResidentProfile();
  // null until the visitor types, so their saved block/flat fills in once it
  // has loaded without needing an effect to copy it across.
  const [typedBlock, setBlock] = useState<string | null>(null);
  const [typedFlat, setFlat] = useState<string | null>(null);
  const block = typedBlock ?? (loaded ? profile.block : "");
  const flat = typedFlat ?? (loaded ? profile.flatNumber : "");
  const [welcoming, setWelcoming] = useState<boolean | null>(null);
  const [kids, setKids] = useState("");
  // Events that ask for each child's details list them one by one instead of
  // taking a count.
  const detailed = String(event.optin_kid_details).toUpperCase() === "TRUE";
  const [children, setChildren] = useState<ChildDraft[]>([]);
  const [mobile, setMobile] = useState("");
  function updateChild(i: number, patch: Partial<ChildDraft>) {
    setChildren((list) => list.map((c, j) => (j === i ? { ...c, ...patch } : c)));
  }
  const [submitting, setSubmitting] = useState(false);
  // Saving can be slow when the server is busy; after a few seconds say so,
  // so people wait instead of tapping again.
  const [slowSave, setSlowSave] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ participating: boolean; kids: number; label: string } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  // An event that collects each child's details is run by the organisers, so
  // residents see no flats list or totals, and nothing needs fetching.
  const { data } = useAsync(
    () => (detailed ? Promise.resolve(null) : api.events.flatList(eventId, refreshKey > 0)),
    [eventId, refreshKey, detailed]
  );

  // An answer the server hasn't confirmed yet. It is kept on the phone and sent
  // again until it lands, so a slow server never costs anyone their answer.
  const [pending, setPending] = useState<FlatPayload | null>(null);
  const [retries, setRetries] = useState(0);
  const sending = useRef(false);

  /** One attempt to send. Returns true when the server has confirmed it. */
  async function send(payload: FlatPayload): Promise<boolean> {
    if (sending.current) return false;
    sending.current = true;
    try {
      const result = await api.events.flatSet(payload);
      clearPending("flat", eventId);
      setPending(null);
      setSaved({ participating: result.participating, kids: result.kids ?? 0, label: `${result.block}-${result.flatNumber}` });
      saveProfile({ ...profile, block: payload.block, flatNumber: payload.flatNumber });
      setRefreshKey((k) => k + 1);
      return true;
    } catch (err) {
      const status = err instanceof ApiClientError ? err.status : null;
      if (isRetryable(status)) {
        setPending(payload); // keep it and keep trying
      } else {
        clearPending("flat", eventId);
        setPending(null);
        setError(err instanceof ApiClientError ? err.message : "Could not save your answer. Please try again.");
      }
      return false;
    } finally {
      sending.current = false;
    }
  }

  // An answer left over from an earlier visit is sent again straight away.
  useEffect(() => {
    const left = loadPending<FlatPayload>("flat", eventId);
    if (left) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPending(left.payload);
      void send(left.payload);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId]);

  // While one is waiting, try again every 20 seconds (up to 12 times).
  useEffect(() => {
    if (!pending || retries >= MAX_AUTO_RETRIES) return;
    const timer = setTimeout(() => {
      setRetries((n) => n + 1);
      void send(pending);
    }, RETRY_EVERY_MS);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, retries]);

  async function save() {
    if (welcoming === null) return;
    setError(null);
    setSubmitting(true);
    const slowTimer = setTimeout(() => setSlowSave(true), 6000);
    const payload: FlatPayload = {
      eventId,
      block,
      flatNumber: flat,
      participating: welcoming,
      kids: detailedMode ? children.length : kidsSupported ? Number(kids) || 0 : 0,
      ...(detailedMode
        ? { children: children.map((c) => ({ name: c.name.trim(), age: Number(c.age), gender: c.gender as FlatChild["gender"] })), mobile }
        : {}),
    };
    // Written down before sending, so closing the page mid-save loses nothing.
    storePending("flat", eventId, payload);
    setRetries(0);
    try {
      await send(payload);
    } finally {
      clearTimeout(slowTimer);
      setSlowSave(false);
      setSubmitting(false);
    }
  }

  // The kids question only appears once the backend reports a kids total, so
  // a backend that hasn't been updated yet shows the plain yes/no form
  // instead of a box whose answer would be thrown away.
  // ...and only when the organiser asked a kids question for this event.
  const kidsSupported = data?.kidsTotal !== undefined && copy.kidsLabel !== null;
  // The details form depends only on the event's own setting. That setting can
  // only be saved by a backend that stores children, and it must not wait on
  // the flats list (which can be slow to load).
  const detailedMode = detailed && copy.kidsLabel !== null;
  const childrenOk = children.every((c) => c.name.trim() && /^\d{1,2}$/.test(c.age) && c.gender);
  const mobileOk = children.length === 0 || /^[6-9]\d{9}$/.test(mobile);
  const byBlock = new Map<string, string[]>();
  (data?.participating ?? []).forEach((f) => byBlock.set(f.block, [...(byBlock.get(f.block) ?? []), f.flat_number]));
  const ready = /^[A-Z]$/.test(block) && /^\d{3}$/.test(flat) && welcoming !== null && (!detailedMode || (childrenOk && mobileOk));

  return (
    <div className="space-y-4">
      {open && (
        <div className="space-y-3 rounded-xl border border-border bg-card p-4">
          {pending && !saved ? (
            <div className="space-y-2 text-sm">
              <p className="font-semibold text-amber-800">Your answer is saved on this phone.</p>
              <p className="text-muted">
                The server is slow right now, so it hasn&apos;t reached the organisers yet. We&apos;ll keep sending it.
                Keep this page open, or come back to it later.
              </p>
              <p className="text-xs text-muted">
                Flat {pending.block}-{pending.flatNumber}: {pending.participating ? "taking part" : "not this time"}
                {pending.kids > 0 ? `, ${pending.kids} ${pending.kids === 1 ? "kid" : "kids"}` : ""}
              </p>
              <button
                type="button"
                onClick={() => {
                  setRetries(0);
                  void send(pending);
                }}
                className="rounded-xl border border-border px-4 py-2 text-xs font-semibold text-maroon"
              >
                Try again now
              </button>
            </div>
          ) : saved ? (
            <p className="text-sm text-green-700">
              Thank you! Flat {saved.label}: {saved.participating ? "taking part 🙌" : "not this time"}
              {saved.kids > 0 ? `, ${saved.kids} ${saved.kids === 1 ? "kid" : "kids"} joining` : ""}.{" "}
              <button type="button" onClick={() => setSaved(null)} className="font-semibold text-maroon underline">
                Change answer
              </button>
            </p>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-sm font-medium">Block</label>
                  <BlockSelect value={block} onChange={setBlock} />
                </div>
                <div className="space-y-1">
                  <label className="text-sm font-medium">Flat (3 digits)</label>
                  <FlatInput value={flat} onChange={setFlat} />
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-sm font-semibold">{copy.question}</p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setWelcoming(true)}
                    className={`flex-1 rounded-xl border py-3 text-sm font-semibold ${
                      welcoming === true ? "border-maroon bg-maroon text-white" : "border-border text-foreground"
                    }`}
                  >
                    Yes, we&apos;re in
                  </button>
                  <button
                    type="button"
                    onClick={() => setWelcoming(false)}
                    className={`flex-1 rounded-xl border py-3 text-sm font-semibold ${
                      welcoming === false ? "border-maroon bg-maroon text-white" : "border-border text-foreground"
                    }`}
                  >
                    Not this time
                  </button>
                </div>
              </div>

              {detailedMode && (
                <div className="space-y-3">
                  <label className="text-sm font-semibold">{copy.kidsLabel}</label>
                  {children.map((child, i) => (
                    <div key={i} className="space-y-2 rounded-lg border border-border p-3">
                      <div className="flex items-center justify-between">
                        <p className="text-xs font-semibold uppercase tracking-wide text-muted">Child {i + 1}</p>
                        <button
                          type="button"
                          onClick={() => setChildren((list) => list.filter((_, j) => j !== i))}
                          className="text-xs font-semibold text-red-600"
                        >
                          Remove
                        </button>
                      </div>
                      <input
                        value={child.name}
                        onChange={(e) => updateChild(i, { name: e.target.value })}
                        placeholder="Name"
                        maxLength={60}
                        className="w-full rounded-lg border border-border bg-card px-3 py-3 text-sm"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          value={child.age}
                          onChange={(e) => updateChild(i, { age: e.target.value.replace(/\D/g, "").slice(0, 2) })}
                          inputMode="numeric"
                          placeholder="Age"
                          className="w-full rounded-lg border border-border bg-card px-3 py-3 text-sm"
                        />
                        <select
                          value={child.gender}
                          onChange={(e) => updateChild(i, { gender: e.target.value })}
                          className="w-full rounded-lg border border-border bg-card px-3 py-3 text-sm"
                        >
                          <option value="" disabled>
                            Gender
                          </option>
                          <option>Boy</option>
                          <option>Girl</option>
                          <option>Other</option>
                        </select>
                      </div>
                    </div>
                  ))}
                  {children.length < 20 && (
                    <button
                      type="button"
                      onClick={() => setChildren((list) => [...list, { ...EMPTY_CHILD }])}
                      className="w-full rounded-xl border border-dashed border-border py-3 text-center text-sm font-semibold text-maroon"
                    >
                      + Add a child
                    </button>
                  )}
                  {children.length > 0 && (
                    <div className="space-y-1">
                      <label className="text-sm font-medium">Contact mobile number</label>
                      <MobileInput value={mobile} onChange={setMobile} />
                      <p className="text-xs text-muted">Only the organisers see the children&apos;s details.</p>
                    </div>
                  )}
                </div>
              )}

              {kidsSupported && !detailedMode && (
              <div className="space-y-1">
                <label className="text-sm font-semibold">{copy.kidsLabel}</label>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={20}
                  value={kids}
                  onChange={(e) => setKids(e.target.value.replace(/\D/g, "").slice(0, 2))}
                  placeholder="0"
                  className="w-full rounded-lg border border-border bg-card px-3 py-3 text-sm"
                />
                <p className="text-xs text-muted">Leave empty if none.</p>
              </div>
              )}

              <button
                type="button"
                disabled={!ready || submitting}
                onClick={save}
                className="w-full rounded-xl bg-maroon py-3 text-sm font-semibold text-white disabled:opacity-60"
              >
                {submitting ? "Saving…" : "Save"}
              </button>
              {slowSave && (
                <p className="text-xs text-muted">
                  Still saving. The server is busy, so this can take up to a minute. Please keep this page open and
                  don&apos;t tap again.
                </p>
              )}
              {error && <p className="text-xs text-red-600">{error}</p>}
            </>
          )}
        </div>
      )}

      {!detailed && (
      <div className="space-y-2">
        <div className={`grid gap-2 ${kidsSupported ? "grid-cols-2" : "grid-cols-1"}`}>
          <div className="rounded-lg border border-border bg-background px-3 py-2.5 text-center">
            <p className="text-lg font-bold leading-tight text-maroon">{data ? data.participating.length : "–"}</p>
            <p className="text-[11px] leading-tight text-muted">flats welcoming</p>
          </div>
          {kidsSupported && (
          <div className="rounded-lg border border-border bg-background px-3 py-2.5 text-center">
            <p className="text-lg font-bold leading-tight text-maroon">{data?.kidsTotal ?? "–"}</p>
            <p className="text-[11px] leading-tight text-muted">
              kids joining{data?.kidsFlats ? ` from ${data.kidsFlats} ${data.kidsFlats === 1 ? "flat" : "flats"}` : ""}
            </p>
          </div>
          )}
        </div>
        {data && data.participating.length > 0 && (
          <Link
            href={`/events/${eventId}/report`}
            className="block rounded-xl border border-border bg-card py-3 text-center text-sm font-semibold text-maroon"
          >
            Download the houses list (PDF)
          </Link>
        )}
        <p className="pt-1 text-xs font-semibold tracking-wide uppercase text-muted">Flats welcoming</p>
        {data && data.participating.length === 0 && <p className="text-sm text-muted">No flats yet.</p>}
        {[...byBlock.entries()].map(([b, flats]) => (
          <p key={b} className="text-sm">
            <span className="font-semibold">Block {b}:</span> {flats.join(", ")}
          </p>
        ))}
      </div>
      )}
    </div>
  );
}
