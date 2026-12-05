"use client";

import { useVolunteerAuth } from "@/lib/VolunteerAuthContext";
import { useBackendState } from "@/lib/useBackendState";
import { describeVersion } from "@/lib/systemStatus";
import PageHeader from "@/components/PageHeader";
import LoadingIndicator from "@/components/LoadingIndicator";

export default function SystemStatusPage() {
  const { idToken } = useVolunteerAuth();
  const { loading, state } = useBackendState(idToken);
  const siteVersion = process.env.NEXT_PUBLIC_APP_VERSION ?? "dev";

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
          <p className="text-xs">Missing: {state.missing.join(", ")}</p>
        </div>
      )}

      {state?.kind === "very-old" && (
        <div className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-semibold">The backend is older than the website.</p>
          <p>It does not know how to report its version. Update every file in the backend and deploy a new version.</p>
        </div>
      )}
    </div>
  );
}
