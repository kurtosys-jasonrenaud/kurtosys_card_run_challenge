const encoder = new TextEncoder();

export const toBase64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export const fromBase64Url = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

export async function sha256(text: string): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text))));
}

/** 256 random bits, URL safe. */
export const randomCode = () => toBase64Url(crypto.getRandomValues(new Uint8Array(32)));

/** Compares secrets by their hashes, so the comparison time says nothing about the secret. */
export const sameSecret = async (a: string, b: string) => (await sha256(a)) === (await sha256(b));

// Recovery codes: 20 characters from an unambiguous alphabet (100 bits), shown once.
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function newRecoveryCode(): string {
  const chars = [...crypto.getRandomValues(new Uint8Array(20))].map((b) => ALPHABET[b % 32]);
  return [0, 5, 10, 15].map((i) => chars.slice(i, i + 5).join("")).join("-");
}

export const normaliseRecoveryCode = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

// Sessions are signed, not stored. `v` must match the person's tokenVersion, so signing out
// (which bumps it) ends every session for that person.

export interface Session {
  sub: string;
  v: number;
  exp: number;
}

export const SESSION_DAYS = 30;

const hmacKey = (secret: string) =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);

export async function signSession(secret: string, sub: string, v: number): Promise<string> {
  const session: Session = { sub, v, exp: Date.now() + SESSION_DAYS * 86_400_000 };
  const body = toBase64Url(encoder.encode(JSON.stringify(session)));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(secret), encoder.encode(body));
  return `${body}.${toBase64Url(new Uint8Array(signature))}`;
}

export async function verifySession(secret: string, token: string): Promise<Session | null> {
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined) return null;
  try {
    const valid = await crypto.subtle.verify(
      "HMAC",
      await hmacKey(secret),
      fromBase64Url(signature),
      encoder.encode(body),
    );
    if (!valid) return null;
    const session = JSON.parse(new TextDecoder().decode(fromBase64Url(body))) as Session;
    if (typeof session.sub !== "string" || typeof session.v !== "number") return null;
    return typeof session.exp === "number" && session.exp > Date.now() ? session : null;
  } catch {
    return null;
  }
}
