"use client";

import { useMemo, useState } from "react";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/useAsync";
import { useVolunteerAuth } from "@/lib/VolunteerAuthContext";
import LoadingIndicator from "@/components/LoadingIndicator";
import PageHeader from "@/components/PageHeader";
import { kidsCsv } from "@/lib/kidsCsv";

/** Every child listed for one Flat Opt-in event that asks for details: name,
 *  age, gender, flat and a contact number, on a printable sheet. Organisers
 *  only; residents never see this. */
export default function KidsListPage() {
  const { idToken } = useVolunteerAuth();
  const { data: events } = useAsync(() => api.events.list(), []);
  const kidEvents = useMemo(
    () => (events ?? []).filter((e) => e.category === "Flat Opt-in" && String(e.optin_kid_details).toUpperCase() === "TRUE"),
    [events]
  );
  const [chosen, setChosen] = useState(() =>
    typeof window === "undefined" ? "" : (new URLSearchParams(window.location.search).get("event") ?? "")
  );
  const event = kidEvents.find((e) => e.event_id === chosen) ?? kidEvents[0];
  const { data, loading, error } = useAsync(
    () => (event ? api.volunteer.flatKids(idToken as string, event.event_id) : Promise.resolve(null)),
    [idToken, event?.event_id]
  );

  const rows = (data ?? []).flatMap((f) => f.children.map((c) => ({ ...c, flat: `${f.block}-${f.flat_number}`, mobile: f.mobile })));

  function downloadExcel() {
    if (!event || !data) return;
    const blob = new Blob([kidsCsv(data)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${event.name.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "event"}-kids-list.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function printList() {
    if (!event) return;
    const previous = document.title;
    document.title = `${event.name} kids list`;
    window.addEventListener("afterprint", () => (document.title = previous), { once: true });
    window.print();
  }

  if (!events) return <LoadingIndicator label="Getting the events…" className="px-5 pt-8" />;
  if (!event) {
    return (
      <div className="flex flex-col gap-4 px-5 pt-8">
        <PageHeader title="Kids list" backHref="/volunteer/events" backLabel="← Events" />
        <p className="text-sm text-muted">No event asks for each child&apos;s details yet.</p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 px-5 pt-8 print:px-0 print:pt-0">
      <div className="print:hidden space-y-3">
        <PageHeader title="Kids list" subtitle={event.name} backHref="/volunteer/events" backLabel="← Events" />
        {kidEvents.length > 1 && (
          <select
            value={event.event_id}
            onChange={(e) => setChosen(e.target.value)}
            className="w-full rounded-lg border border-border bg-card px-3 py-3 text-sm"
          >
            {kidEvents.map((e) => (
              <option key={e.event_id} value={e.event_id}>
                {e.name}
              </option>
            ))}
          </select>
        )}
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={downloadExcel}
            disabled={rows.length === 0}
            className="rounded-xl bg-maroon py-3 text-sm font-semibold text-white disabled:opacity-60"
          >
            Download Excel
          </button>
          <button
            onClick={printList}
            disabled={rows.length === 0}
            className="rounded-xl border border-border py-3 text-sm font-semibold text-maroon disabled:opacity-60"
          >
            Save as PDF / Print
          </button>
        </div>
      </div>
      <h1 className="hidden print:block text-lg font-bold">{event.name}: kids list</h1>

      {loading && <LoadingIndicator />}
      {error && <p className="text-sm text-red-600">{error}</p>}
      {data && rows.length === 0 && <p className="text-sm text-muted">No children listed yet.</p>}
      {rows.length > 0 && (
        <>
          <p className="text-sm text-muted">
            {rows.length} {rows.length === 1 ? "child" : "children"} from {data?.length} {data?.length === 1 ? "flat" : "flats"}
          </p>
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-border text-xs uppercase tracking-wide text-muted">
                <th className="py-2 pr-2">Name</th>
                <th className="py-2 pr-2">Age</th>
                <th className="py-2 pr-2">Gender</th>
                <th className="py-2 pr-2">Flat</th>
                <th className="py-2">Mobile</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i} className="border-b border-border">
                  <td className="py-2 pr-2 font-medium">{r.name}</td>
                  <td className="py-2 pr-2">{r.age}</td>
                  <td className="py-2 pr-2">{r.gender}</td>
                  <td className="py-2 pr-2">{r.flat}</td>
                  <td className="py-2">{r.mobile}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}
