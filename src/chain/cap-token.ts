// Signs the Save link in a Telegram alert so the server can tie it back to that subscription and
// enforce the user's chosen maximum. Without a signature, anyone could subscribe to someone
// else's wallet with a tiny cap and limit what the real owner can deposit.
import { createHmac, timingSafeEqual } from "node:crypto";

function mac(subscriptionId: string, position: string, secret: string): string {
  return createHmac("sha256", secret).update(`save-cap:${subscriptionId}:${position}`).digest("hex").slice(0, 32);
}

export function signCapToken(subscriptionId: string | number, position: string, secret: string): string {
  return `${subscriptionId}.${mac(String(subscriptionId), position, secret)}`;
}

/** Returns the subscription id, or null if the token is malformed, forged or for another position. */
export function readCapToken(token: string, position: string, secret: string): string | null {
  const [id, given] = token.split(".");
  if (!id || !given || !/^\d+$/.test(id)) return null;
  const expected = Buffer.from(mac(id, position, secret));
  const actual = Buffer.from(given);
  return actual.length === expected.length && timingSafeEqual(actual, expected) ? id : null;
}
