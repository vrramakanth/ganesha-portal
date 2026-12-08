/** Google sign-in tokens last about an hour. These helpers read the expiry out
 *  of the token (a standard JWT) so the app can notice an expired session and
 *  ask the organiser to sign in again, instead of failing on every page. */

/** When the token stops being valid, in milliseconds since 1970, or null if it
 *  can't be read (for example the test-mode token). */
export function tokenExpiresAt(token: string): number | null {
  try {
    const part = token.split(".")[1];
    if (!part) return null;
    const json = atob(part.replace(/-/g, "+").replace(/_/g, "/"));
    const exp = (JSON.parse(json) as { exp?: unknown }).exp;
    return typeof exp === "number" && Number.isFinite(exp) ? exp * 1000 : null;
  } catch {
    return null;
  }
}

/** True when the token has expired, or will within `skewMs` (default 30 seconds). */
export function isExpired(token: string, now = Date.now(), skewMs = 30_000): boolean {
  const at = tokenExpiresAt(token);
  return at !== null && at - skewMs <= now;
}

/** How long, in milliseconds, until the token expires, or null if unknown. */
export function msUntilExpiry(token: string, now = Date.now()): number | null {
  const at = tokenExpiresAt(token);
  return at === null ? null : Math.max(0, at - now);
}

/** True for the backend's "your sign-in token is no good any more" reply. */
export function isSessionExpiredError(message: string, status: number): boolean {
  return status === 401 && /expired/i.test(message);
}

export const SESSION_EXPIRED_EVENT = "volunteer-session-expired";
export const SESSION_EXPIRED_MESSAGE = "Your sign-in has expired. Please sign in again to continue.";
