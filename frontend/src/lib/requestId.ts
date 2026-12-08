/** An id for one attempt to send something, so the server can recognise the
 *  same attempt arriving twice (a phone sending again after a timeout) and
 *  not count it twice. Letters, digits and dashes only, 8 to 64 long. */

/** Different every call: for a single tap, such as an RSVP. */
export function newRequestId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    // fall through
  }
  const part = () => Math.floor(Math.random() * 0x100000000).toString(16).padStart(8, "0");
  return `${part()}-${part()}-${part()}`;
}

/** The same for the same content: for a form. Sending identical details again
 *  is recognised as the same sign-up, while changing anything (a fixed typo)
 *  makes a new one. Two 32-bit FNV-1a hashes side by side. */
export function contentRequestId(content: unknown): string {
  const text = JSON.stringify(content);
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ 0xdeadbeef;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b + c, 0x85ebca6b) >>> 0;
    b ^= b >>> 13;
  }
  return `c-${a.toString(16).padStart(8, "0")}${b.toString(16).padStart(8, "0")}`;
}
