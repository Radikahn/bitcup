/** The name Bitbucket gives an uploaded download. Send names composed (NFC), or their accents are dropped. */
export const storedName = (filename: string) =>
  sentName(filename)
    .trim()
    .replace(/\s/g, '_')
    .replace(/[^\p{L}\p{N}_.-]/gu, '');

const sentName = (filename: string) => filename.replace(/["\r\n]/g, '');

/**
 * A one-file multipart body. Built by hand because Expo's FormData percent-encodes file names,
 * and Bitbucket stores them literally: "my report.pdf" would arrive as "my20report.pdf".
 */
export function multipartFile(field: string, filename: string, bytes: Uint8Array): { body: Uint8Array; contentType: string } {
  const boundary = `----BitCup${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`;
  const encoder = new TextEncoder();
  const head = encoder.encode(
    `--${boundary}\r\nContent-Disposition: form-data; name="${field}"; filename="${sentName(filename)}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
  );
  const tail = encoder.encode(`\r\n--${boundary}--\r\n`);
  const body = new Uint8Array(head.length + bytes.length + tail.length);
  body.set(head, 0);
  body.set(bytes, head.length);
  body.set(tail, head.length + bytes.length);
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}
