"use client";

import { api } from "@/lib/api";
import { useAsync } from "@/lib/useAsync";
import { backendState, type BackendState } from "@/lib/systemStatus";
import required from "@/lib/requiredActions.json";

/** Asks the backend what it offers and compares with what this website needs.
 *  An "Unknown action" reply means the backend predates the health route. */
export function useBackendState(idToken: string | null): { loading: boolean; state: BackendState | null } {
  const { loading, data, error } = useAsync(async () => {
    if (!idToken) return null;
    try {
      return await api.volunteer.systemHealth(idToken);
    } catch (e) {
      if (/unknown action/i.test((e as Error).message)) return "old" as const;
      throw e;
    }
  }, [idToken]);
  if (loading || error || data === null) return { loading, state: null };
  return { loading: false, state: backendState(required, data === "old" ? null : data) };
}
