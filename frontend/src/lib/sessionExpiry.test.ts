import test from "node:test";
import assert from "node:assert/strict";
import { isExpired, isSessionExpiredError, msUntilExpiry, tokenExpiresAt } from "./sessionExpiry.ts";

function jwt(exp: number) {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${enc({ alg: "RS256" })}.${enc({ exp })}.sig`;
}

test("reads the expiry from a token", () => {
  assert.equal(tokenExpiresAt(jwt(2000)), 2_000_000);
});

test("a token we can't read never counts as expired", () => {
  assert.equal(tokenExpiresAt("TEST_TOKEN"), null);
  assert.equal(isExpired("TEST_TOKEN"), false);
  assert.equal(msUntilExpiry("TEST_TOKEN"), null);
});

test("expired, and nearly expired, tokens are caught", () => {
  const now = 1_000_000;
  assert.equal(isExpired(jwt(500), now), true);
  assert.equal(isExpired(jwt(1010), now), true); // 10s left, inside the 30s margin
  assert.equal(isExpired(jwt(2000), now), false);
  assert.equal(msUntilExpiry(jwt(1500), now), 500_000);
});

test("only the expired-token reply counts as a lapsed session", () => {
  assert.equal(isSessionExpiredError("Invalid or expired Google sign-in token", 401), true);
  assert.equal(isSessionExpiredError("Missing idToken", 401), false);
  assert.equal(isSessionExpiredError("Invalid or expired Google sign-in token", 500), false);
});
