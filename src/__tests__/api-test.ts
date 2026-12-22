import { BitbucketClient, buildUrl, encodeFilePath, path } from '@/api/client';
import { ApiError } from '@/api/errors';
import type { Repository } from '@/api/models';
import { and, quote } from '@/api/query-string';
import { clientWith, mockClient } from '@/test-utils';

const respond = (status: number, body = '', headers: Record<string, string> = {}) => ({
  status,
  headers: { get: (n: string) => headers[n] ?? null },
  text: async () => body,
});

test('paths and queries are encoded', () => {
  expect(path`/repositories/${'a b'}/${'{uuid}'}`).toBe('/repositories/a%20b/%7Buuid%7D');
  expect(encodeFilePath('src/a#b/c d.ts')).toBe('src/a%23b/c%20d.ts');
  expect(buildUrl('/x', { state: ['OPEN', 'MERGED'], q: undefined, page: 2 })).toBe('https://api.bitbucket.org/2.0/x?state=OPEN&state=MERGED&page=2');
});

test('credentials never leave api.bitbucket.org', () => {
  expect(() => buildUrl('https://evil.example/2.0/user')).toThrow('Refusing');
  expect(() => buildUrl('https://api.bitbucket.org.evil.example/')).toThrow('Refusing');
});

test('query values are quoted safely', () => {
  expect(quote('say "hi"\\')).toBe('"say \\"hi\\"\\\\"');
  expect(and('a = 1', false, 'b = 2')).toBe('a = 1 AND b = 2');
  expect(and(undefined, null)).toBeUndefined();
});

test('errors carry kind, message and missing scopes', async () => {
  const body = JSON.stringify({ error: { message: 'Your credentials lack one or more required privilege scopes.', detail: { required: ['pullrequest:write'] } } });
  const error = await clientWith(async () => respond(403, body)).get('/x').catch((e) => e);
  expect(error).toBeInstanceOf(ApiError);
  expect(error).toMatchObject({ kind: 'forbidden', requiredScopes: ['pullrequest:write'] });
  await expect(clientWith(async () => respond(429, '', { 'Retry-After': '30' })).get('/x')).rejects.toMatchObject({ kind: 'rate-limited', retryAfterSeconds: 30 });
  await expect(clientWith(async () => respond(502, '<html>')).get('/x')).rejects.toMatchObject({ kind: 'server' });
  await expect(clientWith(async () => Promise.reject(new TypeError('offline'))).get('/x')).rejects.toMatchObject({ kind: 'network' });
});

test('an anonymous request sends no credentials, and being refused does not end the session', async () => {
  const onUnauthorized = jest.fn(async () => true);
  const transport = jest.fn(async () => respond(401));
  const client = new BitbucketClient({ getAuthorization: async () => 'Basic x', onUnauthorized }, transport);
  await expect(client.get('/hook_events/repository', { anonymous: true })).rejects.toMatchObject({ kind: 'forbidden' });
  expect(onUnauthorized).not.toHaveBeenCalled();
  expect(transport.mock.calls).toEqual([[expect.any(String), expect.objectContaining({ headers: { Accept: 'application/json', 'Cache-Control': 'no-store' } })]]);
});

test('the sample server pages, filters and sorts like Bitbucket', async () => {
  const { client } = mockClient();
  const first = await client.get<{ values: Repository[]; next?: string }>('/repositories/northwind', { query: { pagelen: 2, sort: 'name' } });
  expect(first.values.map((r) => r.name)).toEqual(['infrastructure', 'payments-api']);
  expect((await client.getAll<Repository>('/repositories/northwind', { query: { pagelen: 2, sort: 'name' } })).map((r) => r.name)).toEqual([
    'infrastructure',
    'payments-api',
    'storefront-web',
  ]);
  const filtered = await client.getAll<Repository>('/repositories/northwind', { query: { q: 'name ~ "PAY" OR (language = "typescript" AND project.key IN ("STORE"))' } });
  expect(filtered).toHaveLength(2);
});
