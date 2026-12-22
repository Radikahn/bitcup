import { ApiError, networkError, timeoutError } from './errors';

export type RequestBody = string | FormData | Uint8Array;

/** The slice of `fetch` the client needs. `fetch` satisfies it, and so does the demo server. */
export type Transport = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: RequestBody; signal?: AbortSignal; redirect?: 'manual'; credentials?: 'omit' },
) => Promise<TransportResponse>;

export interface TransportResponse {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  /** Where there is one, text is read from here instead, to tell a slow reply from a stalled one. */
  body?: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> } } | null;
}

/** expo/fetch has no time limits of its own. Bitbucket gives up on its slowest answers sooner than this. */
const ANSWER_MS = 60_000;
/** An answer that has started can take as long as it needs, unless nothing arrives for this long. */
const SILENCE_MS = 30_000;
/** Progress sending can't be seen, so a body adds the time it takes on a connection that is barely usable. */
const UPLOAD_BYTES_PER_MS = 16;

/**
 * Sends one request, and gives up when nothing happens for too long rather than when it takes long.
 * A failure to get through is reported as a connection problem, unless the caller cancelled.
 */
export async function patiently(transport: Transport, url: string, init: Parameters<Transport>[1]): Promise<TransportResponse> {
  const { signal: caller, method, body } = init;
  const abort = new AbortController();
  const cancel = () => abort.abort();
  if (caller?.aborted) cancel();
  else caller?.addEventListener('abort', cancel);
  const within = async <T>(ms: number, work: Promise<T>): Promise<T> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const limit = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(timeoutError(method !== 'GET'));
        cancel();
      }, ms);
    });
    try {
      return await Promise.race([work, limit]);
    } catch (error) {
      throw caller?.aborted || error instanceof ApiError ? error : networkError();
    } finally {
      clearTimeout(timer);
    }
  };

  const size = typeof body === 'string' ? body.length : body instanceof Uint8Array ? body.byteLength : 0;
  const response = await within(ANSWER_MS + size / UPLOAD_BYTES_PER_MS, transport(url, { ...init, signal: abort.signal }));
  return {
    status: response.status,
    headers: response.headers,
    text: () => readText(response, (work) => within(SILENCE_MS, work)),
  };
}

async function readText(response: TransportResponse, wait: <T>(work: Promise<T>) => Promise<T>): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return wait(response.text());
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await wait(reader.read());
    if (done) break;
    if (!value) continue;
    chunks.push(value);
    size += value.byteLength;
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  // A byte order mark is part of the file: dropping it would change the file when an edit is saved.
  return new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
}
