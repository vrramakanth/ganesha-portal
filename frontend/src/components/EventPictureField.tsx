"use client";

import { useRef, useState } from "react";
import { api, ApiClientError } from "@/lib/api";
import { makeShareCard } from "@/lib/shareCard";
import { useVolunteerAuth } from "@/lib/VolunteerAuthContext";

const MAX_SOURCE_BYTES = 25 * 1024 * 1024;

/** The event's share picture: choose a file from this device (it is fitted to
 *  the share card and uploaded) or paste an address. The address ends up in
 *  the text box named lookImage, which the form saves with the rest. */
export default function EventPictureField({ initial }: { initial?: string }) {
  const { idToken } = useVolunteerAuth();
  const [value, setValue] = useState(initial ?? "");
  const [preview, setPreview] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const [broken, setBroken] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function onFile(file: File | undefined) {
    if (!file) return;
    setMessage(null);
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
      setMessage({ kind: "error", text: "Please choose a JPEG, PNG or WebP picture." });
      return;
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setMessage({ kind: "error", text: "That picture is very large. Please choose one under 25 MB." });
      return;
    }
    setWorking(true);
    try {
      const card = await makeShareCard(file);
      const { url } = await api.volunteer.uploadEventImage(idToken as string, card.base64, card.mimeType);
      setValue(url);
      setPreview(card.previewUrl);
      setBroken(false);
      setMessage({ kind: "ok", text: "Picture uploaded. Press Save Changes to use it on the event." });
    } catch (err) {
      setMessage({
        kind: "error",
        text: err instanceof ApiClientError || err instanceof Error ? err.message : "Could not upload this picture. Please try again.",
      });
    } finally {
      setWorking(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  const shown = preview ?? (value && !broken ? value : null);

  return (
    <div className="space-y-2">
      <label className="text-[11px] font-semibold text-muted uppercase tracking-wide">Share picture (optional)</label>
      {shown && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={shown}
          alt="Event picture"
          onError={() => setBroken(true)}
          className="w-full max-h-40 rounded-lg border border-border object-cover"
        />
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          disabled={working}
          className="rounded-lg bg-maroon px-3 py-2 text-xs font-semibold text-white disabled:opacity-60"
        >
          {working ? "Fitting and uploading…" : value ? "Choose a different picture" : "Choose a picture from this device"}
        </button>
        {value && !working && (
          <button
            type="button"
            onClick={() => {
              setValue("");
              setPreview(null);
              setMessage(null);
            }}
            className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-foreground"
          >
            Remove
          </button>
        )}
      </div>
      <input
        ref={fileInput}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="hidden"
        onChange={(e) => void onFile(e.target.files?.[0])}
      />
      {message && (
        <p className={`text-xs ${message.kind === "ok" ? "text-green-700" : "text-red-600"}`}>{message.text}</p>
      )}
      <input
        name="lookImage"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setPreview(null);
          setBroken(false);
        }}
        placeholder="Or paste a picture address: /images/my-poster.jpg or https://…"
        className="w-full rounded-lg border border-border px-3 py-2.5 text-sm"
      />
      <p className="text-xs text-muted">
        Shown at the top of the event page and on the WhatsApp link card. Any picture works: a tall poster is shown whole
        on a darkened background, so nothing is cut off.
      </p>
    </div>
  );
}
