/** Reads a step log a piece at a time with `Range`, so a long build isn't downloaded over and over. */
import type { BitbucketClient } from '@/api/client';
import { ApiError, errorFromResponse, networkError } from '@/api/errors';
import { appendToLog, emptyLog, type LogState, type StepCommands } from './log-buffer';

export interface LogData extends LogState {
  /** The next byte to ask for. */
  offset: number;
  /** False until Bitbucket has a log for this step. */
  exists: boolean;
}

export const noLog: LogData = { ...emptyLog, offset: 0, exists: false };

/** Bytes a string takes as UTF-8, which is what `Range` counts. */
export function utf8Length(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/**
 * A finished step's log moves to storage, and Bitbucket redirects there with a signed URL. Storage
 * refuses requests carrying our credentials, and has no business seeing them, so the redirect is
 * followed by hand.
 */
async function requestLog(client: BitbucketClient, url: string, range: Record<string, string>, signal?: AbortSignal) {
  const response = await client.send(
    'GET',
    url,
    undefined,
    { signal, redirect: 'manual' },
    { Accept: 'application/octet-stream, text/plain, */*', 'Cache-Control': 'no-cache', ...range },
  );
  const signed = response.headers.get('Location');
  if (!signed) return response;
  let stored;
  try {
    stored = await fetch(signed, { headers: range, signal, credentials: 'omit' });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw networkError();
  }
  if (stored.status >= 400) throw errorFromResponse(stored.status, '', stored.headers.get('Retry-After'));
  return stored;
}

export async function fetchLog(
  client: BitbucketClient,
  url: string,
  previous: LogData,
  commands: StepCommands,
  signal?: AbortSignal,
): Promise<LogData> {
  let response;
  try {
    // From the first read on, because the answer then says how many bytes it holds.
    response = await requestLog(client, url, { Range: `bytes=${previous.offset}-` }, signal);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return previous.exists ? previous : noLog;
    // Nothing past what we already have.
    if (error instanceof ApiError && error.status === 416) return previous;
    throw error;
  }

  let chunk = await response.text();
  // A server that ignores Range sends everything again.
  const base = response.status === 206 ? previous : noLog;
  const range = /bytes (\d+)-(\d+)/.exec(response.headers.get('Content-Range') ?? '');
  let offset = range ? Number(range[2]) + 1 : base.offset + utf8Length(chunk);

  // A piece can end partway through a character; leave it to be fetched whole next time. Bytes that
  // were never valid text also come out as \uFFFD, and then the length can't be worked out from the text.
  const whole = chunk.replace(/\uFFFD+$/, '');
  if (response.status === 206 && whole !== chunk && !whole.includes('\uFFFD')) {
    chunk = whole;
    offset = base.offset + utf8Length(whole);
  }

  return { ...appendToLog(base, chunk, commands), offset, exists: true };
}
