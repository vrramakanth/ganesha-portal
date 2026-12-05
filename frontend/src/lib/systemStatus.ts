/** Compares what the website needs with what the backend offers. */
export function missingActions(required: readonly string[], offered: readonly string[]): string[] {
  const have = new Set(offered);
  return required.filter((a) => !have.has(a));
}

/** Plain-language state of the backend, from the health call's outcome. */
export type BackendState =
  | { kind: "ok"; version: string }
  | { kind: "behind"; version: string; missing: string[] }
  | { kind: "very-old" }; // health route itself is missing: backend predates safe releases

export function backendState(
  required: readonly string[],
  health: { version: string; actions: string[] } | null
): BackendState {
  if (!health) return { kind: "very-old" };
  const missing = missingActions(required, health.actions);
  return missing.length ? { kind: "behind", version: health.version, missing } : { kind: "ok", version: health.version };
}

export function describeVersion(v: string): string {
  return v === "unstamped" ? "pasted by hand (no version stamp)" : v;
}
