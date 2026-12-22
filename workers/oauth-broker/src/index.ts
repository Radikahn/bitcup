/**
 * Holds the OAuth client secret that Bitbucket's token endpoint requires, so the app doesn't have to.
 *
 *   app      GET  /authorize?code_challenge&code_challenge_method=S256&state
 *   broker   → Bitbucket's consent page, with a signed state carrying the challenge
 *   browser  GET  /callback?code&state
 *   broker   → bitcup://oauth?code=<grant>&state
 *   app      POST /token    { code: <grant>, code_verifier }
 *   app      POST /refresh  { refresh_token }
 *
 * Another app can register the bitcup:// scheme and read that last redirect. Bitbucket has no PKCE, so
 * the broker provides it. The grant is Bitbucket's code *encrypted* together with the challenge. If the
 * code itself were visible, a thief could send it back through /callback with a state for a challenge
 * of their own and receive a grant they could redeem.
 *
 * Nothing is stored or logged.
 */
import { challengeFor, decrypt, encrypt, sign, verify } from './seal';

export interface Env {
  BITBUCKET_CLIENT_ID: string;
  BITBUCKET_CLIENT_SECRET: string;
  /** At least 32 random characters. Changing it only interrupts sign-ins in progress. */
  STATE_SECRET: string;
  /** Requests per address; see wrangler.jsonc. */
  LIMITER?: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

const AUTHORIZE_URL = 'https://bitbucket.org/site/oauth2/authorize';
const TOKEN_URL = 'https://bitbucket.org/site/oauth2/access_token';
const APP_REDIRECT = 'bitcup://oauth';

const STATE_LIFETIME_MS = 10 * 60_000; // time to sign in, with 2FA
const GRANT_LIFETIME_MS = 2 * 60_000; // the app redeems it at once
const MAX_BODY = 16_384;
const UPSTREAM_TIMEOUT_MS = 20_000;

interface State {
  challenge: string;
  appState: string;
  expires: number;
}
interface Grant {
  code: string;
  challenge: string;
  expires: number;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await route(request, env);
    } catch {
      // Never let an exception message out: it could quote a token.
      return failure(500, 'server_error');
    }
  },
};

async function route(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const routes: Record<string, { method: string; run: () => Promise<Response> }> = {
    '/authorize': { method: 'GET', run: () => authorize(url, env) },
    '/callback': { method: 'GET', run: () => callback(url, env) },
    '/token': { method: 'POST', run: () => token(request, env) },
    '/refresh': { method: 'POST', run: () => refresh(request, env) },
  };
  const match = Object.hasOwn(routes, url.pathname) ? routes[url.pathname] : undefined;
  if (!match) return failure(404, 'not_found');
  if (request.method !== match.method) return failure(405, 'method_not_allowed', { Allow: match.method });
  if (!env.BITBUCKET_CLIENT_ID || !env.BITBUCKET_CLIENT_SECRET || !(env.STATE_SECRET?.length >= 32)) {
    return failure(500, 'misconfigured');
  }
  // The app reads this as temporary, so a busy network never signs anyone out.
  const allowed = await env.LIMITER?.limit({ key: request.headers.get('CF-Connecting-IP') ?? '' });
  if (allowed && !allowed.success) return failure(429, 'too_many_requests', { 'Retry-After': '60' });
  return match.run();
}

async function authorize(url: URL, env: Env): Promise<Response> {
  const challenge = url.searchParams.get('code_challenge') ?? '';
  const appState = url.searchParams.get('state') ?? '';
  if (
    url.searchParams.get('code_challenge_method') !== 'S256' ||
    !/^[A-Za-z0-9_-]{43}$/.test(challenge) ||
    !/^[A-Za-z0-9_-]{16,128}$/.test(appState)
  ) {
    return failure(400, 'invalid_request');
  }
  const state = await sign(env.STATE_SECRET, { challenge, appState, expires: Date.now() + STATE_LIFETIME_MS } satisfies State);
  // No redirect_uri: Bitbucket then uses the one registered on the consumer, which can't be tampered with.
  return redirect(`${AUTHORIZE_URL}?${new URLSearchParams({ client_id: env.BITBUCKET_CLIENT_ID, response_type: 'code', state })}`);
}

async function callback(url: URL, env: Env): Promise<Response> {
  const state = await verify<State>(env.STATE_SECRET, url.searchParams.get('state') ?? '');
  if (!state) return page(400, "This sign-in link isn't valid. Go back to BitCup and try again.");
  const back = (params: Record<string, string>) => redirect(`${APP_REDIRECT}?${new URLSearchParams({ ...params, state: state.appState })}`);

  if (state.expires < Date.now()) return back({ error: 'expired' });
  const error = url.searchParams.get('error');
  if (error) return back({ error: error === 'access_denied' ? 'access_denied' : 'server_error' });
  const code = url.searchParams.get('code');
  if (!code) return back({ error: 'server_error' });
  const grant: Grant = { code, challenge: state.challenge, expires: Date.now() + GRANT_LIFETIME_MS };
  return back({ code: await encrypt(env.STATE_SECRET, grant) });
}

async function token(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const { code, code_verifier: verifier } = body;
  if (typeof code !== 'string' || typeof verifier !== 'string' || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) {
    return failure(400, 'invalid_request');
  }
  const grant = await decrypt<Grant>(env.STATE_SECRET, code);
  if (!grant || grant.expires < Date.now() || grant.challenge !== (await challengeFor(verifier))) return failure(400, 'invalid_grant');
  return requestTokens(env, { grant_type: 'authorization_code', code: grant.code });
}

async function refresh(request: Request, env: Env): Promise<Response> {
  const body = await readJson(request);
  if (body instanceof Response) return body;
  const { refresh_token: refreshToken } = body;
  if (typeof refreshToken !== 'string' || !refreshToken) return failure(400, 'invalid_request');
  return requestTokens(env, { grant_type: 'refresh_token', refresh_token: refreshToken });
}

/**
 * `invalid_grant` tells the app the session is over, so it must only mean that. Anything else, such as
 * an outage or a mistake in this worker's own credentials, is `unavailable`, which the app retries.
 */
async function requestTokens(env: Env, form: Record<string, string>): Promise<Response> {
  let status: number;
  let data: Record<string, unknown>;
  try {
    const response = await fetch(TOKEN_URL, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: `Basic ${btoa(`${env.BITBUCKET_CLIENT_ID}:${env.BITBUCKET_CLIENT_SECRET}`)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(form).toString(),
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
    });
    status = response.status;
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    return failure(502, 'unavailable');
  }
  if (status !== 200) return isRejectedGrant(status, data) ? failure(400, 'invalid_grant') : failure(502, 'unavailable');

  const refreshToken = data.refresh_token ?? form.refresh_token;
  if (typeof data.access_token !== 'string' || typeof refreshToken !== 'string' || typeof data.expires_in !== 'number') {
    return failure(502, 'unavailable');
  }
  return json(200, { access_token: data.access_token, refresh_token: refreshToken, expires_in: data.expires_in });
}

/**
 * Bitbucket doesn't follow RFC 6749 here. A dead refresh token is 403 `unauthorized_client`, "refresh_token
 * is invalid", and a bad code is 400 `invalid_request`, "authorization_code is invalid". The same error names
 * also cover bad client credentials, so the description has to decide. (Checked December 2026.)
 */
function isRejectedGrant(status: number, data: Record<string, unknown>): boolean {
  if (status !== 400 && status !== 401 && status !== 403) return false;
  if (data.error === 'invalid_grant') return true;
  return /^(refresh_token|authorization_code) (is|has) (invalid|expired|revoked)/i.test(String(data.error_description ?? ''));
}

async function readJson(request: Request): Promise<Record<string, unknown> | Response> {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    return failure(415, 'unsupported_media_type');
  }
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY) return failure(413, 'too_large');
  const text = await readText(request);
  if (text === null) return failure(413, 'too_large');
  try {
    const body: unknown = JSON.parse(text);
    if (body && typeof body === 'object' && !Array.isArray(body)) return body as Record<string, unknown>;
  } catch {
    // Handled below.
  }
  return failure(400, 'invalid_request');
}

/** The body, or null as soon as it is too large: a chunked one doesn't say its size beforehand. */
async function readText(request: Request): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let text = '';
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BODY) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

const BASE_HEADERS = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
};

function json(status: number, data: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), { status, headers: { ...BASE_HEADERS, 'Content-Type': 'application/json', ...headers } });
}
const failure = (status: number, error: string, headers?: Record<string, string>) => json(status, { error }, headers);
const redirect = (location: string) => new Response(null, { status: 302, headers: { ...BASE_HEADERS, Location: location } });
const page = (status: number, message: string) =>
  new Response(message, { status, headers: { ...BASE_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' } });
