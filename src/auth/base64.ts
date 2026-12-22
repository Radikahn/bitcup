/** btoa only takes Latin-1, so text goes through UTF-8 first. Emails and names can hold any character. */
export function base64(text: string): string {
  return bytesToBase64(new TextEncoder().encode(text));
}

export function base64Url(bytes: Uint8Array): string {
  return toUrlSafe(bytesToBase64(bytes));
}

export const toUrlSafe = (encoded: string) => encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
