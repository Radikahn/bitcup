/** @jest-environment node */
import worker, { type Env } from '../index';
import { challengeFor, encrypt, sign } from '../seal';

const env: Env = { BITBUCKET_CLIENT_ID: 'client', BITBUCKET_CLIENT_SECRET: 'client-secret', STATE_SECRET: 's'.repeat(40) };
const ORIGIN = 'https://broker.test';
const verifier = 'v'.repeat(43);
const appState = 'app-state-0123456789';
const upstream = jest.fn<Promise<Response>, [string, RequestInit]>();
const realFetch = globalThis.fetch;

beforeEach(() => {
  upstream.mockReset();
  upstream.mockImplementation(async () => Response.json({ access_token: 'access', refresh_token: 'refresh-2', expires_in: 7200, scopes: 'account' }));
  globalThis.fetch = upstream as unknown as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
  jest.useRealTimers();
});

const get = (path: string) => worker.fetch(new Request(ORIGIN + path), env);
const post = (path: string, body: unknown, headers: Record<string, string> = { 'Content-Type': 'application/json' }) =>
  worker.fetch(new Request(ORIGIN + path, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) }), env);
const location = (response: Response) => new URL(response.headers.get('Location')!);

async function begin(challengeVerifier = verifier) {
  const query = new URLSearchParams({ code_challenge: await challengeFor(challengeVerifier), code_challenge_method: 'S256', state: appState });
  return location(await get(`/authorize?${query}`));
}
/** Runs a sign-in up to the redirect into the app. */
async function grantFor(code = 'bitbucket-code', challengeVerifier = verifier) {
  const state = (await begin(challengeVerifier)).searchParams.get('state')!;
  return location(await get(`/callback?${new URLSearchParams({ code, state })}`));
}

test('a full sign-in returns tokens to the app that started it', async () => {
  const consent = await begin();
  expect(consent.origin + consent.pathname).toBe('https://bitbucket.org/site/oauth2/authorize');
  expect(consent.searchParams.get('client_id')).toBe('client');
  expect(consent.searchParams.get('response_type')).toBe('code');

  const redirect = await grantFor();
  expect(redirect.href).toMatch(/^bitcup:\/\/oauth\?/);
  expect(redirect.searchParams.get('state')).toBe(appState);

  const response = await post('/token', { code: redirect.searchParams.get('code'), code_verifier: verifier });
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(await response.json()).toEqual({ access_token: 'access', refresh_token: 'refresh-2', expires_in: 7200 });
  const [url, init] = upstream.mock.calls[0];
  expect(url).toBe('https://bitbucket.org/site/oauth2/access_token');
  expect(init.body).toBe('grant_type=authorization_code&code=bitbucket-code');
  expect((init.headers as Record<string, string>).Authorization).toBe(`Basic ${btoa('client:client-secret')}`);
});

test('stops reading a body that is too large, even when its length is not given', async () => {
  let sent = 0;
  const endless = new ReadableStream({
    pull(controller) {
      sent += 4096;
      if (sent > 1_000_000) controller.close();
      else controller.enqueue(new Uint8Array(4096).fill(97));
    },
  });
  const init = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: endless, duplex: 'half' };
  const response = await worker.fetch(new Request(`${ORIGIN}/refresh`, init as RequestInit), env);
  expect(response.status).toBe(413);
  expect(sent).toBeLessThan(50_000);
});

test('an address that asks too often is turned away before Bitbucket is asked', async () => {
  const limit = jest.fn(async ({ key }: { key: string }) => ({ success: key !== '192.0.2.1' }));
  const refresh = (address: string) =>
    worker.fetch(
      new Request(`${ORIGIN}/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': address },
        body: JSON.stringify({ refresh_token: 'refresh-1' }),
      }),
      { ...env, LIMITER: { limit } },
    );
  expect((await refresh('192.0.2.1')).status).toBe(429);
  expect(upstream).not.toHaveBeenCalled();
  expect((await refresh('192.0.2.2')).status).toBe(200);
});

describe('a stolen redirect', () => {
  test('is useless without the verifier', async () => {
    const code = (await grantFor()).searchParams.get('code');
    const response = await post('/token', { code, code_verifier: 'w'.repeat(43) });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: 'invalid_grant' });
    expect(upstream).not.toHaveBeenCalled();
  });

  test("doesn't reveal Bitbucket's code, so it can't be laundered through a new sign-in", async () => {
    const redirect = await grantFor('bitbucket-code');
    expect(redirect.href).not.toContain('bitbucket-code');
    const sealed = redirect.searchParams.get('code')!;
    expect(Buffer.from(sealed, 'base64url').toString('latin1')).not.toContain('bitbucket-code');
    // The thief passes the sealed code off as Bitbucket's, with a challenge they know the verifier for.
    const thief = 'w'.repeat(43);
    const relaundered = (await grantFor(sealed, thief)).searchParams.get('code');
    await post('/token', { code: relaundered, code_verifier: thief });
    expect(upstream.mock.calls[0][1].body).toBe(`grant_type=authorization_code&code=${sealed}`); // not a code Bitbucket knows
  });
});

describe('state', () => {
  test('is refused when tampered with, or signed with another key', async () => {
    const state = (await begin()).searchParams.get('state')!;
    const [body, mac] = state.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url').toString()), appState: 'someone-else-0123' })).toString('base64url');
    const foreign = await sign('x'.repeat(40), { challenge: 'c', appState, expires: Date.now() + 1000 });
    for (const bad of [`${forged}.${mac}`, foreign, body, `${state}.x`, '', '%%%']) {
      const response = await get(`/callback?${new URLSearchParams({ code: 'x', state: bad })}`);
      expect(response.status).toBe(400);
      expect(response.headers.get('Location')).toBeNull();
    }
  });

  test('expires', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    const state = (await begin()).searchParams.get('state')!;
    jest.setSystemTime(Date.now() + 11 * 60_000);
    const redirect = location(await get(`/callback?${new URLSearchParams({ code: 'x', state })}`));
    expect(redirect.searchParams.get('error')).toBe('expired');
    expect(redirect.searchParams.get('code')).toBeNull();
  });
});

test('a grant expires, and only this broker can make one', async () => {
  const challenge = await challengeFor(verifier);
  const make = (secret: string, expires: number) => encrypt(secret, { code: 'c', challenge, expires });
  const old = await make(env.STATE_SECRET, Date.now() - 1);
  const foreign = await make('x'.repeat(40), Date.now() + 60_000);
  // A signed state must not pass as a grant either.
  const state = (await begin()).searchParams.get('state')!;
  for (const code of [old, foreign, state, 'garbage', '']) {
    expect((await post('/token', { code, code_verifier: verifier })).status).toBe(400);
  }
  expect(upstream).not.toHaveBeenCalled();
});

test('declining on Bitbucket goes back to the app', async () => {
  const state = (await begin()).searchParams.get('state')!;
  const redirect = location(await get(`/callback?${new URLSearchParams({ error: 'access_denied', state })}`));
  expect(redirect.searchParams.get('error')).toBe('access_denied');
  expect(redirect.searchParams.get('state')).toBe(appState);
});

describe('refresh', () => {
  test('returns the rotated token', async () => {
    const response = await post('/refresh', { refresh_token: 'refresh-1' });
    expect(await response.json()).toEqual({ access_token: 'access', refresh_token: 'refresh-2', expires_in: 7200 });
    expect(upstream.mock.calls[0][1].body).toBe('grant_type=refresh_token&refresh_token=refresh-1');
  });

  // Bodies as Bitbucket really sends them.
  test.each([
    ['a dead refresh token', 403, { error: 'unauthorized_client', error_description: 'refresh_token is invalid' }, 400, 'invalid_grant'],
    ['a standard rejection', 400, { error: 'invalid_grant' }, 400, 'invalid_grant'],
    ['bad client credentials', 400, { error: 'invalid_client', error_description: 'failed to retrieve client' }, 502, 'unavailable'],
    ['missing client credentials', 400, { error: 'unauthorized_client', error_description: 'Client credentials missing' }, 502, 'unavailable'],
    ['an outage', 503, { error: 'invalid_grant' }, 502, 'unavailable'],
    ['a malformed success', 200, { access_token: 'x' }, 502, 'unavailable'],
  ])('maps %s', async (_name, status, body, expected, error) => {
    upstream.mockImplementation(async () => Response.json(body, { status }));
    const response = await post('/refresh', { refresh_token: 'r' });
    expect(response.status).toBe(expected);
    expect(await response.json()).toEqual({ error });
  });

  test('reports a network failure as temporary', async () => {
    upstream.mockRejectedValue(new Error('refresh-1 leaked'));
    const response = await post('/refresh', { refresh_token: 'refresh-1' });
    expect(response.status).toBe(502);
    expect(await response.text()).toBe('{"error":"unavailable"}');
  });
});

test('validates requests', async () => {
  const challenge = await challengeFor(verifier);
  const authorize = (params: Record<string, string>) => get(`/authorize?${new URLSearchParams(params)}`);
  expect((await authorize({ code_challenge: challenge, state: appState })).status).toBe(400);
  expect((await authorize({ code_challenge: challenge, code_challenge_method: 'plain', state: appState })).status).toBe(400);
  expect((await authorize({ code_challenge: 'short', code_challenge_method: 'S256', state: appState })).status).toBe(400);
  expect((await authorize({ code_challenge: challenge, code_challenge_method: 'S256', state: 'x' })).status).toBe(400);
  expect((await get('/')).status).toBe(404);
  expect((await get('/constructor')).status).toBe(404);
  const wrongMethod = await get('/token');
  expect(wrongMethod.status).toBe(405);
  expect(wrongMethod.headers.get('Allow')).toBe('POST');
  expect((await post('/authorize', {})).status).toBe(405);
  expect((await post('/refresh', 'refresh_token=x', { 'Content-Type': 'application/x-www-form-urlencoded' })).status).toBe(415);
  expect((await post('/refresh', '{')).status).toBe(400);
  expect((await post('/refresh', '[]')).status).toBe(400);
  expect((await post('/refresh', { refresh_token: 1 })).status).toBe(400);
  expect((await post('/refresh', { refresh_token: 'x'.repeat(20_000) })).status).toBe(413);
  expect((await post('/token', { code: 'x', code_verifier: 'short' })).status).toBe(400);
  expect(upstream).not.toHaveBeenCalled();
});

test('every response is uncacheable and HTTPS-only', async () => {
  const state = (await begin()).searchParams.get('state')!;
  const responses = [
    await get(`/callback?${new URLSearchParams({ code: 'x', state })}`),
    await get('/callback?state=bad'),
    await get('/nowhere'),
    await get('/token'),
    await post('/refresh', { refresh_token: 'r' }),
    await post('/refresh', '{'),
  ];
  for (const { headers } of responses) {
    expect(headers.get('Cache-Control')).toBe('no-store');
    expect(headers.get('Strict-Transport-Security')).toBe('max-age=31536000; includeSubDomains');
  }
});

test('logs nothing, even when things go wrong', async () => {
  const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((method) => jest.spyOn(console, method));
  const code = (await grantFor()).searchParams.get('code');
  await post('/token', { code, code_verifier: verifier });
  await post('/token', { code: 'bad', code_verifier: verifier });
  upstream.mockRejectedValue(new Error('down'));
  await post('/refresh', { refresh_token: 'r' });
  for (const spy of spies) expect(spy).not.toHaveBeenCalled();
});

test('refuses to run half configured', async () => {
  const response = await worker.fetch(new Request(`${ORIGIN}/refresh`, { method: 'POST' }), { ...env, STATE_SECRET: 'short' });
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ error: 'misconfigured' });
});
