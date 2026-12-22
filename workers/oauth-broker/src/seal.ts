/** Signed and encrypted tokens, so the broker can remember a sign-in without storing it. */
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) throw new Error('Not base64url');
  return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}

/** One secret, two independent keys: a signed state can never pass as an encrypted grant. */
async function deriveKey(secret: string, purpose: 'state' | 'grant'): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, ['deriveKey']);
  const params = { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: encoder.encode(`bitcup-oauth-broker/${purpose}`) };
  return purpose === 'state'
    ? crypto.subtle.deriveKey(params, material, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign', 'verify'])
    : crypto.subtle.deriveKey(params, material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function sign(secret: string, payload: unknown): Promise<string> {
  const body = encoder.encode(JSON.stringify(payload));
  const mac = await crypto.subtle.sign('HMAC', await deriveKey(secret, 'state'), body);
  return `${toBase64Url(body)}.${toBase64Url(new Uint8Array(mac))}`;
}

/** The payload, or null when the signature doesn't match. */
export async function verify<T>(secret: string, token: string): Promise<T | null> {
  try {
    const [body, mac, ...rest] = token.split('.');
    if (rest.length) return null;
    const bytes = fromBase64Url(body);
    const valid = await crypto.subtle.verify('HMAC', await deriveKey(secret, 'state'), fromBase64Url(mac), bytes);
    return valid ? (JSON.parse(decoder.decode(bytes)) as T) : null;
  } catch {
    return null;
  }
}

const IV_BYTES = 12;

export async function encrypt(secret: string, payload: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await deriveKey(secret, 'grant'), encoder.encode(JSON.stringify(payload)));
  const out = new Uint8Array(IV_BYTES + data.byteLength);
  out.set(iv);
  out.set(new Uint8Array(data), IV_BYTES);
  return toBase64Url(out);
}

/** The payload, or null when the token was altered or made with another secret. */
export async function decrypt<T>(secret: string, token: string): Promise<T | null> {
  try {
    const bytes = fromBase64Url(token);
    const iv = bytes.slice(0, IV_BYTES);
    const data = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await deriveKey(secret, 'grant'), bytes.slice(IV_BYTES));
    return JSON.parse(decoder.decode(data)) as T;
  } catch {
    return null;
  }
}

/** PKCE's S256 transform. */
export async function challengeFor(verifier: string): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(verifier))));
}
