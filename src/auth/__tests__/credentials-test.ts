import * as SecureStore from 'expo-secure-store';

import { BitbucketClient, type Transport } from '@/api/client';
import { basicAuthorization, credentialsFor } from '../credentials';
import type { OAuthSession } from '../session';
import { sessionStore } from '../session-store';

const HOUR = 3_600_000;
const user = { type: 'user' as const, uuid: '{u1}', display_name: 'Ada' };
let count = 0;
/** Each test gets its own tokens: rejected ones are remembered for as long as the app runs. */
function oauthSession(expiresAt = Date.now() + HOUR): OAuthSession {
  count++;
  return { id: 'u1', user, kind: 'oauth', accessToken: `access-${count}`, refreshToken: `refresh-${count}`, expiresAt };
}
const current = () => sessionStore.getState().sessions.find((s) => s.id === 'u1') as OAuthSession;
const saved = async () => JSON.parse((await SecureStore.getItemAsync('bitcup.session.u1'))!) as OAuthSession;

const broker = jest.fn<Promise<{ status: number; text(): Promise<string> }>, [string, { body: string }]>();
const reply = (status: number, body: unknown) => ({ status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)) });
const renewed = (n: number | string) => reply(200, { access_token: `new-access-${n}`, refresh_token: `new-refresh-${n}`, expires_in: 7200 });

/** Bitbucket, accepting one access token. */
function bitbucket(accepted: () => string) {
  const requests: string[] = [];
  const transport: Transport = async (_url, init) => {
    requests.push(init.headers.Authorization);
    await new Promise((resolve) => setTimeout(resolve, 1));
    const ok = init.headers.Authorization === `Bearer ${accepted()}`;
    return { status: ok ? 200 : 401, headers: { get: () => null }, text: async () => '{}' };
  };
  return { requests, client: new BitbucketClient(credentialsFor(current), transport) };
}

const realFetch = globalThis.fetch;
beforeEach(async () => {
  process.env.EXPO_PUBLIC_OAUTH_BROKER_URL = 'https://broker.test';
  broker.mockReset();
  globalThis.fetch = broker as unknown as typeof fetch;
  await sessionStore.signOut('u1');
});
afterEach(() => {
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

test('basic credentials survive an email with non-ASCII characters', () => {
  const [scheme, value] = basicAuthorization('jösé+漢@example.com', 'tok').split(' ');
  expect(scheme).toBe('Basic');
  expect(Buffer.from(value, 'base64').toString('utf8')).toBe('jösé+漢@example.com:tok');
});

test('requests failing together renew once, and all succeed', async () => {
  await sessionStore.signIn(oauthSession());
  broker.mockImplementation(async () => renewed('a'));
  const { client } = bitbucket(() => 'new-access-a');
  await Promise.all(Array.from({ length: 12 }, () => client.get('/user')));
  expect(broker).toHaveBeenCalledTimes(1);
  expect(JSON.parse(broker.mock.calls[0][1].body)).toEqual({ refresh_token: `refresh-${count}` });
});

test("a 401 that arrives after another request renewed doesn't renew again", async () => {
  await sessionStore.signIn(oauthSession());
  broker.mockImplementation(async () => renewed('b'));
  const credentials = credentialsFor(current);
  const stale = await credentials.getAuthorization();
  expect(await credentials.onUnauthorized(stale)).toBe(true);
  expect(await credentials.onUnauthorized(stale)).toBe(true);
  expect(broker).toHaveBeenCalledTimes(1);
});

test('two clients for the same account share one renewal', async () => {
  await sessionStore.signIn(oauthSession(Date.now() + 30_000));
  broker.mockImplementation(async () => renewed('c'));
  const headers = await Promise.all([credentialsFor(current).getAuthorization(), credentialsFor(current).getAuthorization()]);
  expect(headers).toEqual(['Bearer new-access-c', 'Bearer new-access-c']);
  expect(broker).toHaveBeenCalledTimes(1);
});

test('renews shortly before expiry, and saves the new tokens before using them', async () => {
  await sessionStore.signIn(oauthSession(Date.now() + 60_000));
  broker.mockImplementation(async () => renewed('d'));
  let savedAtRequest: OAuthSession | undefined;
  const client = new BitbucketClient(credentialsFor(current), async () => {
    savedAtRequest = await saved();
    return { status: 200, headers: { get: () => null }, text: async () => '{}' };
  });
  await client.get('/user');
  expect(savedAtRequest).toMatchObject({ accessToken: 'new-access-d', refreshToken: 'new-refresh-d' });
  expect(savedAtRequest!.expiresAt).toBeGreaterThan(Date.now() + HOUR);
});

test.each([
  ['offline', () => Promise.reject(new TypeError('Network request failed')), 'network'],
  ['the broker is down', async () => reply(502, { error: 'unavailable' }), 'server'],
  ['a proxy answers with a page', async () => reply(400, '<html>'), 'server'],
])('%s: the session is kept and works later', async (_name, failure, kind) => {
  await sessionStore.signIn(oauthSession(Date.now() - 1));
  const before = current();
  broker.mockImplementation(failure);
  const { client, requests } = bitbucket(() => 'new-access-e');
  await expect(client.get('/user')).rejects.toMatchObject({ kind });
  expect(requests).toEqual([]);
  expect(current()).toEqual(before);
  expect(await saved()).toEqual(before);
  broker.mockImplementation(async () => renewed('e'));
  await client.get('/user');
});

test("failing to renew after a 401 is reported as a connection problem, not as signed out", async () => {
  await sessionStore.signIn(oauthSession());
  broker.mockRejectedValue(new TypeError('Network request failed'));
  await expect(bitbucket(() => 'other').client.get('/user')).rejects.toMatchObject({ kind: 'network' });
});

test('a token with a moment left is used when renewing early fails', async () => {
  const session = oauthSession(Date.now() + 60_000);
  await sessionStore.signIn(session);
  broker.mockRejectedValue(new TypeError('Network request failed'));
  await bitbucket(() => session.accessToken).client.get('/user');
});

test('a rejected refresh token ends the session, and is only tried once', async () => {
  await sessionStore.signIn(oauthSession(Date.now() - 1));
  broker.mockImplementation(async () => reply(400, { error: 'invalid_grant' }));
  const { client } = bitbucket(() => 'never');
  await expect(client.get('/user')).rejects.toMatchObject({ kind: 'unauthorized' });
  await expect(client.get('/user')).rejects.toMatchObject({ kind: 'unauthorized' });
  expect(broker).toHaveBeenCalledTimes(1);
});

test("doesn't spend the refresh token while its replacement couldn't be saved", async () => {
  await sessionStore.signIn(oauthSession(Date.now() - 1));
  const write = jest.spyOn(SecureStore, 'setItemAsync').mockRejectedValue(new Error('locked'));
  await expect(credentialsFor(current).getAuthorization()).rejects.toMatchObject({ kind: 'server' });
  expect(broker).not.toHaveBeenCalled();
  write.mockRestore();
});

test("signing out during a renewal leaves nothing behind", async () => {
  const session = oauthSession(Date.now() - 1);
  await sessionStore.signIn(session);
  let finish = () => {};
  broker.mockImplementation(() => new Promise((resolve) => (finish = () => resolve(renewed('f')))));
  const pending = credentialsFor(() => current() ?? session).getAuthorization();
  while (!broker.mock.calls.length) await new Promise((resolve) => setTimeout(resolve, 1));
  await sessionStore.signOut('u1');
  finish();
  await pending;
  expect(current()).toBeUndefined();
  expect(await SecureStore.getItemAsync('bitcup.session.u1')).toBeNull();
});

test("a renewal can't overwrite a newer sign-in to the same account", async () => {
  await sessionStore.signIn(oauthSession(Date.now() - 1));
  let finish = () => {};
  broker.mockImplementation(() => new Promise((resolve) => (finish = () => resolve(renewed('g')))));
  const pending = credentialsFor(current).getAuthorization();
  while (!broker.mock.calls.length) await new Promise((resolve) => setTimeout(resolve, 1));
  const fresh = oauthSession();
  await sessionStore.signIn(fresh);
  finish();
  expect(await pending).toBe(`Bearer ${fresh.accessToken}`);
  expect(await saved()).toEqual(fresh);
});

test('an API token has nothing to renew', async () => {
  await sessionStore.signIn({ id: 'u1', user, kind: 'api-token', email: 'a@b.c', token: 't' });
  const credentials = credentialsFor(current);
  expect(await credentials.onUnauthorized(await credentials.getAuthorization())).toBe(false);
  expect(broker).not.toHaveBeenCalled();
});
