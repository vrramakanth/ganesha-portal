"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useVolunteerAuth } from "@/lib/VolunteerAuthContext";
import { formatSeconds, reportText, summarise, timeCalls, verdict, type CheckResult } from "@/lib/speedCheck";
import { useBackendState } from "@/lib/useBackendState";
import { describeVersion } from "@/lib/systemStatus";
import PageHeader from "@/components/PageHeader";
import LoadingIndicator from "@/components/LoadingIndicator";

export default function SystemStatusPage() {
  const { idToken } = useVolunteerAuth();
  const { loading, state } = useBackendState(idToken);
  const siteVersion = process.env.NEXT_PUBLIC_APP_VERSION ?? "dev";
  const [results, setResults] = useState<CheckResult[]>([]);
  const [running, setRunning] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function runSpeedCheck() {
    if (!idToken || running) return;
    setResults([]);
    setCopied(false);
    const checks: [string, () => Promise<unknown>][] = [
      ["Event list", () => api.events.list()],
      ["Festival info", () => api.festival.get()],
      ["Blocks", () => api.blocks.list()],
      ["Sign-in check", () => api.volunteer.authCheck(idToken)],
      ["Dashboard", () => api.volunteer.dashboard(idToken)],
    ];
    for (const [name, fn] of checks) {
      setRunning(name);
      const done = await timeCalls(name, fn);
      setResults((prev) => [...prev, done]);
    }
    setRunning(null);
  }

  async function copyReport() {
    try {
      await navigator.clipboard.writeText(reportText(results));
      setCopied(true);
    } catch {
      // clipboard can be blocked; the numbers are on screen to screenshot instead
    }
  }

  return (
    <div className="flex flex-col gap-6 px-5 pt-8">
      <PageHeader title="System status" subtitle="Is the website and the backend in step?" backHref="/volunteer/more" backLabel="← More" />

      <div className="rounded-xl border border-border bg-card divide-y divide-border text-sm">
        <div className="flex justify-between px-4 py-3">
          <span className="text-muted">Website version</span>
          <span className="font-mono">{siteVersion}</span>
        </div>
        <div className="flex justify-between gap-3 px-4 py-3">
          <span className="text-muted">Backend version</span>
          <span className="text-right">
            {loading ? "Checking…" : state?.kind === "very-old" ? "Too old to report" : state ? describeVersion(state.version) : "Could not check"}
          </span>
        </div>
      </div>

      {loading && <LoadingIndicator />}

      {state?.kind === "ok" && (
        <p className="rounded-xl border border-green-300 bg-green-50 p-4 text-sm text-green-900">
          All good. The backend has every feature this website uses.
        </p>
      )}

      {state?.kind === "behind" && (
        <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">The backend is behind the website.</p>
          <p>Some buttons will show “Unknown action” until the backend is updated. Update every file in the backend (not just one) and deploy a new version.</p>
          <p className="text-xs">
            Missing: {state.missing.slice(0, 10).join(", ")}
            {state.missing.length > 10 ? ` and ${state.missing.length - 10} more` : ""}
          </p>
        </div>
      )}

      {state?.kind === "very-old" && (
        <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">The backend is older than the website.</p>
          <p>It does not know how to report its version. Update every file in the backend and deploy a new version.</p>
        </div>
      )}

      <section className="space-y-3">
        <div className="space-y-1">
          <h2 className="text-sm font-semibold tracking-wide uppercase text-muted">Speed check</h2>
          <p className="text-xs text-muted">
            Times the main backend calls from this phone, three times each. It only reads, and takes up to a minute
            when the server is slow.
          </p>
        </div>
        <button
          type="button"
          onClick={runSpeedCheck}
          disabled={running !== null || !idToken}
          className="w-full rounded-xl bg-maroon py-3 text-sm font-semibold text-white disabled:opacity-60"
        >
          {running ? `Checking ${running}…` : results.length ? "Run again" : "Run speed check"}
        </button>
        {results.length > 0 && (
          <div className="rounded-xl border border-border bg-card divide-y divide-border text-sm">
            {results.map((r) => {
              const row = summarise(r);
              const tone =
                row.grade === "fast" ? "text-green-700" : row.grade === "slow" ? "text-amber-700" : "text-red-600";
              return (
                <div key={row.name} className="flex items-center justify-between gap-3 px-4 py-3">
                  <span>{row.name}</span>
                  <span className={`text-right ${tone}`}>
                    {row.grade === "failed" ? "Failed" : formatSeconds(row.medianMs)}
                    <span className="block text-[11px] text-muted">
                      slowest {formatSeconds(row.worstMs)}
                      {row.failures ? `, ${row.failures} failed` : ""}
                    </span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
        {running === null && results.length > 0 && (
          <div className="space-y-2">
            <p className="rounded-xl border border-border bg-card p-3 text-sm">{verdict(results)}</p>
            <button
              type="button"
              onClick={copyReport}
              className="w-full rounded-xl border border-border py-2.5 text-sm font-semibold text-maroon"
            >
              {copied ? "Copied" : "Copy results to share"}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
