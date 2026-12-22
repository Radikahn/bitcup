import { ApiError, networkError } from '@/api/errors';
import type { OAuthTokens } from './session';
import { withTimeLimit } from './time-limit';

/**
 * The OAuth token broker (workers/oauth-broker), or null when this build has none. OAuth must then
 * not be offered at all.
 */
export function brokerUrl(): string | null {
  const url = process.env.EXPO_PUBLIC_OAUTH_BROKER_URL?.trim().replace(/\/+$/, '');
  if (!url) return null;
  // Tokens pass through it. Plain http is only for a broker running on the developer's machine.
  const secure = url.startsWith('https://') || (__DEV__ && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url));
  return secure ? url : null;
}

const TIMEOUT_MS = 30_000;

export const exchangeCode = (code: string, verifier: string) => requestTokens('/token', { code, code_verifier: verifier });
export const refreshTokens = (refreshToken: string) => requestTokens('/refresh', { refresh_token: refreshToken });

/** Throws `unauthorized` only when Bitbucket definitely rejected the grant; anything else may work later. */
async function requestTokens(path: string, body: Record<string, string>): Promise<OAuthTokens> {
  const origin = brokerUrl();
  if (!origin) throw new ApiError('server', "This version of BitCup can't renew Bitbucket sign-ins. Use an API token instead.");
  const { status, text } = await withTimeLimit(TIMEOUT_MS, async (signal) => {
    const response = await fetch(origin + path, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal,
      credentials: 'omit',
    });
    return { status: response.status, text: await response.text() };
  }).catch(() => {
    throw networkError();
  });

  let data: { error?: unknown; access_token?: unknown; refresh_token?: unknown; expires_in?: unknown } = {};
  try {
    data = JSON.parse(text) ?? {};
  } catch {
    // An error page from the network in between: treated as temporary below.
  }
  if (status === 400 && data.error === 'invalid_grant') {
    throw new ApiError('unauthorized', 'Your sign-in has expired. Sign in again to continue.', 401);
  }
  if (status !== 200 || typeof data.access_token !== 'string' || typeof data.refresh_token !== 'string' || typeof data.expires_in !== 'number') {
    throw new ApiError('server', "BitCup's sign-in service isn't responding. Try again in a moment.", status);
  }
  return { accessToken: data.access_token, refreshToken: data.refresh_token, expiresAt: Date.now() + data.expires_in * 1000 };
}
