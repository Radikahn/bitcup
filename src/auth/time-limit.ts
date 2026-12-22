import { networkError } from '@/api/errors';

/**
 * Expo's fetch waits forever when a connection stalls. Signing in and renewing tokens hold up everything
 * behind them, so they give up and report a connection problem instead.
 */
export async function withTimeLimit<T>(ms: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(networkError());
      abort.abort();
    }, ms);
  });
  try {
    return await Promise.race([run(abort.signal), limit]);
  } finally {
    clearTimeout(timer);
  }
}
