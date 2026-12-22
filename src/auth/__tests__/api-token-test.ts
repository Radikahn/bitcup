import { verifyApiToken } from '../api-token';

const request = jest.fn();
const realFetch = globalThis.fetch;
const response = (status: number, body: unknown = '', scopes: string | null = null) => ({
  status,
  headers: { get: (name: string) => (name.toLowerCase() === 'x-oauth-scopes' ? scopes : null) },
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
});
const ada = { type: 'user', uuid: '{u1}', display_name: 'Ada' };
/** Real 401s are the same whichever half is wrong. */
const bitbucket = (basic: ReturnType<typeof response>, bearer = response(401)) =>
  request.mockImplementation(async (_url: string, init: { headers: Record<string, string> }) => (init.headers.Authorization.startsWith('Basic ') ? basic : bearer));

beforeEach(() => {
  request.mockReset();
  globalThis.fetch = request as unknown as typeof fetch;
});
afterEach(() => void (globalThis.fetch = realFetch));

test('accepts a token pasted with stray whitespace, and reads its scopes', async () => {
  bitbucket(response(200, ada, 'read:user:bitbucket, read:repository:bitbucket'));
  const session = await verifyApiToken(' josé@example.com ', ' ATATT3x\nabc= \n');
  expect(session).toMatchObject({
    id: 'u1',
    kind: 'api-token',
    email: 'josé@example.com',
    token: 'ATATT3xabc=',
    scopes: ['read:user:bitbucket', 'read:repository:bitbucket'],
  });
  const [url, init] = request.mock.calls[0];
  expect(url).toBe('https://api.bitbucket.org/2.0/user');
  expect(Buffer.from(init.headers.Authorization.slice(6), 'base64').toString()).toBe('josé@example.com:ATATT3xabc=');
});

test('tells a wrong email from a wrong token', async () => {
  bitbucket(response(401), response(200, ada));
  await expect(verifyApiToken('a@b.c', 'secret-token')).rejects.toMatchObject({ field: 'email' });
  bitbucket(response(401), response(401));
  await expect(verifyApiToken('a@b.c', 'secret-token')).rejects.toMatchObject({ field: 'token' });
});

test('explains a token that cannot read the user', async () => {
  const lacking = { type: 'error', error: { message: 'Your credentials lack one or more required privilege scopes.' } };
  bitbucket(response(403, lacking));
  await expect(verifyApiToken('a@b.c', 't')).rejects.toMatchObject({ field: 'token', message: expect.stringContaining('read:user:bitbucket') });
});

test('reports no connection as such', async () => {
  request.mockRejectedValue(new TypeError('Network request failed'));
  await expect(verifyApiToken('a@b.c', 't')).rejects.toMatchObject({ kind: 'network' });
});

test('checks what it can without calling Bitbucket', async () => {
  await expect(verifyApiToken('not an email', 't')).rejects.toMatchObject({ field: 'email' });
  await expect(verifyApiToken('a@b.c', '  ')).rejects.toMatchObject({ field: 'token' });
  await expect(verifyApiToken('a@b.c', 'ATBBxyz')).rejects.toThrow('app password');
  expect(request).not.toHaveBeenCalled();
});

test('no error ever quotes the token', async () => {
  for (const status of [400, 401, 403, 404, 429, 500]) {
    bitbucket(response(status, 'secret-token'));
    const error: Error = await verifyApiToken('a@b.c', 'secret-token').then(() => { throw new Error('accepted'); }, (e) => e);
    expect(`${error.message} ${JSON.stringify(error)}`).not.toContain('secret-token');
  }
});
