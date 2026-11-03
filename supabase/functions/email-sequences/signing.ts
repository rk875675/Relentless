/**
 * Signed links (unsubscribe, one-tap answers) and Resend webhook verification.
 * Web Crypto only, so this runs in Deno and under Node for the tests.
 */

export type LinkToken = {
  /** u = unsubscribe, f = feedback answer */
  k: "u" | "f";
  /** The email_sequence_sends id the link belongs to, or "test" for test emails. */
  s: string;
  /** Present on test emails. Nothing is changed when a test link is used. */
  t?: 1;
};

const encoder = new TextEncoder();
const SEND_ID = /^(test|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function base64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function fromBase64Url(value: string): Uint8Array {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0));
}

export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacSha256(key: Uint8Array, message: string): Promise<Uint8Array> {
  // Deno's WebCrypto types reject Uint8Array<ArrayBufferLike>; the bytes are unchanged.
  const raw = (value: Uint8Array): BufferSource =>
    value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer;
  const cryptoKey = await crypto.subtle.importKey("raw", raw(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, raw(encoder.encode(message))));
}

export async function signToken(secret: string, token: LinkToken): Promise<string> {
  const body = base64Url(encoder.encode(JSON.stringify(token)));
  const signature = base64Url(await hmacSha256(encoder.encode(secret), `es1.${body}`));
  return `${body}.${signature}`;
}

/** The token's contents if the signature is valid, otherwise null. */
export async function verifyToken(secret: string, value: string): Promise<LinkToken | null> {
  if (!secret || !value) return null;
  const [body, signature, extra] = value.split(".");
  if (!body || !signature || extra !== undefined) return null;
  const expected = base64Url(await hmacSha256(encoder.encode(secret), `es1.${body}`));
  if (!timingSafeEqual(signature, expected)) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(fromBase64Url(body)));
    if ((parsed?.k !== "u" && parsed?.k !== "f") || typeof parsed.s !== "string" || !SEND_ID.test(parsed.s)) {
      return null;
    }
    return parsed.t === 1 ? { k: parsed.k, s: parsed.s, t: 1 } : { k: parsed.k, s: parsed.s };
  } catch {
    return null;
  }
}

/**
 * Resend signs webhooks with Svix: HMAC-SHA256 over "id.timestamp.body" with
 * the base64 key after "whsec_". The signature header can hold several
 * space-separated "v1,<base64>" values (during key rotation).
 */
export async function verifySvix(
  secret: string,
  headers: { id: string | null; timestamp: string | null; signature: string | null },
  body: string,
  nowSeconds: number,
  toleranceSeconds = 300,
): Promise<boolean> {
  const { id, timestamp, signature } = headers;
  if (!secret || !id || !timestamp || !signature) return false;
  const sentAt = Number(timestamp);
  if (!Number.isFinite(sentAt) || Math.abs(nowSeconds - sentAt) > toleranceSeconds) return false;

  let key: Uint8Array;
  try {
    key = Uint8Array.from(atob(secret.startsWith("whsec_") ? secret.slice(6) : secret), (c) => c.charCodeAt(0));
  } catch {
    return false;
  }
  const digest = await hmacSha256(key, `${id}.${timestamp}.${body}`);
  let binary = "";
  for (const b of digest) binary += String.fromCharCode(b);
  const expected = btoa(binary);

  return signature.split(" ").some((part) => {
    const [version, value] = part.split(",");
    return version === "v1" && typeof value === "string" && timingSafeEqual(value, expected);
  });
}
