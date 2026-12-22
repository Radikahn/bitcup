import { createHash, randomBytes } from 'node:crypto';
import * as WebBrowser from 'expo-web-browser';

import { redirectSystemPath } from '@/app/+native-intent';
import { brokerUrl } from '../broker';
import { signInWithOAuth } from '../oauth';

jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn() }));
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  CryptoEncoding: { BASE64: 'base64' },
  getRandomBytes: (n: number) => new Uint8Array(jest.requireActual<{ randomBytes: typeof randomBytes }>('node:crypto').randomBytes(n)),
  digestStringAsync: async (_: string, text: string) =>
    jest.requireActual<{ createHash: typeof createHash }>('node:crypto').createHash('sha256').update(text).digest('base64'),
}));

const open = jest.mocked(WebBrowser.openAuthSessionAsync);
const request = jest.fn();
const realFetch = globalThis.fetch;
const response = (status: number, body: unknown) => ({ status, headers: { get: () => null }, text: async () => JSON.stringify(body) });

beforeEach(() => {
  process.env.EXPO_PUBLIC_OAUTH_BROKER_URL = 'https://broker.test/';
  open.mockReset();
  request.mockReset();
  request.mockImplementation(async (url: string) =>
    url === 'https://broker.test/token'
      ? response(200, { access_token: 'access', refresh_token: 'refresh', expires_in: 7200 })
      : response(200, { type: 'user', uuid: '{u1}', display_name: 'Ada' }),
  );
  globalThis.fetch = request as unknown as typeof fetch;
});
afterEach(() => void (globalThis.fetch = realFetch));

/** Answers the sign-in page with a redirect; receives the state the app sent. */
const answer = (redirect: (state: string) => string) =>
  open.mockImplementation(async (url) => ({ type: 'success', url: redirect(new URL(url).searchParams.get('state')!) }));

test('signs in with a challenge that matches the verifier it later sends', async () => {
  answer((state) => `bitcup://oauth?code=grant%2B1&state=${state}`);
  const session = await signInWithOAuth({ fresh: true });
  expect(session).toMatchObject({ id: 'u1', kind: 'oauth', accessToken: 'access', refreshToken: 'refresh' });
  expect(session!.expiresAt).toBeGreaterThan(Date.now() + 7_000_000);

  const [url, redirect, options] = open.mock.calls[0];
  const sent = new URL(url);
  expect(sent.origin + sent.pathname).toBe('https://broker.test/authorize');
  expect(sent.searchParams.get('code_challenge_method')).toBe('S256');
  expect(redirect).toBe('bitcup://oauth');
  expect(options).toMatchObject({ preferEphemeralSession: true });

  const body = JSON.parse(request.mock.calls[0][1].body);
  expect(body.code).toBe('grant+1');
  expect(createHash('sha256').update(body.code_verifier).digest('base64url')).toBe(sent.searchParams.get('code_challenge'));
  expect(request.mock.calls.map(([, init]) => init.credentials)).toEqual(['omit', 'omit']);
  expect(request.mock.calls[1][1].headers.Authorization).toBe('Bearer access');
});

test('refuses a redirect it did not ask for', async () => {
  answer(() => 'bitcup://oauth?code=attacker&state=someone-elses-state');
  await expect(signInWithOAuth({ fresh: false })).rejects.toThrow("didn't come from BitCup");
  answer((state) => `https://evil.test/oauth?code=x&state=${state}`);
  await expect(signInWithOAuth({ fresh: false })).rejects.toThrow("didn't come from BitCup");
  expect(request).not.toHaveBeenCalled();
});

test('backing out is not an error', async () => {
  open.mockResolvedValue({ type: WebBrowser.WebBrowserResultType?.CANCEL ?? ('cancel' as never) });
  expect(await signInWithOAuth({ fresh: false })).toBeNull();
  answer((state) => `bitcup://oauth?error=access_denied&state=${state}`);
  expect(await signInWithOAuth({ fresh: false })).toBeNull();
  answer((state) => `bitcup://oauth?error=expired&state=${state}`);
  await expect(signInWithOAuth({ fresh: false })).rejects.toThrow('took too long');
});

test('is only configured with a secure broker address', () => {
  for (const [value, expected] of [
    ['', null],
    ['http://broker.test', null],
    ['http://localhost.evil.test', null],
    ['https://broker.test//', 'https://broker.test'],
    ['http://localhost:8787', 'http://localhost:8787'],
  ] as const) {
    process.env.EXPO_PUBLIC_OAUTH_BROKER_URL = value;
    expect(brokerUrl()).toBe(expected);
  }
});

test('the router ignores OAuth redirects and nothing else', () => {
  const route = (path: string) => redirectSystemPath({ path, initial: false });
  expect(route('bitcup://oauth?code=x&state=y')).toBeNull();
  expect(route('bitcup:///oauth?error=x')).toBeNull();
  expect(route('bitcup://repo/northwind/oauth')).toBe('bitcup://repo/northwind/oauth');
  expect(route('bitcup://oauthors')).toBe('bitcup://oauthors');
  expect(route('/settings')).toBe('/settings');
});
