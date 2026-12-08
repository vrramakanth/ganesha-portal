/** An answer that is saved on the person's phone until the server has
 *  confirmed it, so a slow or busy server never costs them their answer. */

export type PendingSave<T> = { payload: T; savedAt: number };

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const keyFor = (kind: string, id: string) => `gw_pending_${kind}_${id}`;

function safeStore(): Store | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function loadPending<T>(kind: string, id: string, store: Store | null = safeStore()): PendingSave<T> | null {
  try {
    const raw = store?.getItem(keyFor(kind, id));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingSave<T>;
    return parsed && typeof parsed === "object" && "payload" in parsed ? parsed : null;
  } catch {
    return null;
  }
}

export function storePending<T>(kind: string, id: string, payload: T, store: Store | null = safeStore(), now = Date.now()) {
  try {
    store?.setItem(keyFor(kind, id), JSON.stringify({ payload, savedAt: now } satisfies PendingSave<T>));
  } catch {
    // storage can be full or blocked; the save still goes ahead, just without the safety net
  }
}

export function clearPending(kind: string, id: string, store: Store | null = safeStore()) {
  try {
    store?.removeItem(keyFor(kind, id));
  } catch {
    // nothing to do
  }
}

/** Should a failed send be kept and retried? Timeouts, a server error or no
 *  connection: yes. A clear refusal (bad input, closed event): no, it would
 *  fail again, so the person is told instead. */
export function isRetryable(status: number | null): boolean {
  if (status === null) return true; // no connection
  return status >= 500 || status === 408 || status === 429;
}
