/** A quick timing of the backend's main calls, run from the organiser's own
 *  phone, so slowness can be reported as numbers (and located) instead of
 *  "it's slow". Only reads: it never writes anything. */

export type Sample = { ms: number; ok: boolean };
export type CheckResult = { name: string; samples: Sample[] };

export type Grade = "fast" | "slow" | "very-slow" | "failed";

export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

/** Apps Script normally answers in 1.5 to 3 seconds. */
export function grade(ms: number, ok: boolean): Grade {
  if (!ok) return "failed";
  if (ms < 3000) return "fast";
  if (ms < 8000) return "slow";
  return "very-slow";
}

export function summarise(result: CheckResult) {
  const times = result.samples.filter((s) => s.ok).map((s) => s.ms);
  const failures = result.samples.length - times.length;
  const med = median(times);
  const worst = Math.max(0, ...result.samples.map((s) => s.ms));
  return {
    name: result.name,
    medianMs: med,
    worstMs: worst,
    failures,
    grade: times.length === 0 ? ("failed" as Grade) : grade(med, true),
  };
}

/** One plain-language line for the whole run. */
export function verdict(results: CheckResult[]): string {
  const rows = results.map(summarise);
  if (rows.length === 0) return "";
  const failed = rows.filter((r) => r.grade === "failed");
  if (failed.length === rows.length) return "Nothing answered. The backend is down or unreachable right now.";
  const slow = rows.filter((r) => r.grade === "slow" || r.grade === "very-slow");
  if (failed.length === 0 && slow.length === 0) return "The backend is answering normally.";
  if (slow.length === rows.length) return "Everything is slow. The backend is overloaded or its Sheet is very large.";
  const names = [...failed, ...slow].map((r) => r.name).join(", ");
  return `Mostly fine, but slow or failing on: ${names}.`;
}

export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

/** Plain text of the results, to paste into a chat. */
export function reportText(results: CheckResult[], when = new Date()): string {
  const lines = results.map((r) => {
    const s = summarise(r);
    return `${s.name}: typical ${formatSeconds(s.medianMs)}, slowest ${formatSeconds(s.worstMs)}${s.failures ? `, ${s.failures} failed` : ""}`;
  });
  return [`Speed check ${when.toISOString()}`, ...lines, verdict(results)].join("\n");
}

/** Times `fn` `rounds` times, one after another. A call that throws counts as failed. */
export async function timeCalls(
  name: string,
  fn: () => Promise<unknown>,
  rounds = 3,
  now: () => number = () => performance.now()
): Promise<CheckResult> {
  const samples: Sample[] = [];
  for (let i = 0; i < rounds; i++) {
    const start = now();
    try {
      await fn();
      samples.push({ ms: Math.round(now() - start), ok: true });
    } catch {
      samples.push({ ms: Math.round(now() - start), ok: false });
    }
  }
  return { name, samples };
}
