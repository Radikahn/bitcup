import { API_ORIGIN, encodeFilePath, path, type Transport, type TransportResponse } from '@/api/client';
import { ApiError } from '@/api/errors';
import { clientWith, mockClient } from '@/test-utils';

const respond = (body = '', status = 200): TransportResponse => ({ status, headers: { get: () => null }, text: async () => body });

test("requests use neither the system's cache nor its cookies, which accounts share", async () => {
  const transport = jest.fn<ReturnType<Transport>, Parameters<Transport>>(async () => respond('{}'));
  await clientWith(transport).get('/user');
  expect(transport.mock.calls[0][1]).toMatchObject({ credentials: 'omit', headers: { 'Cache-Control': 'no-store' } });
});

test("a name from a link can't point a request at something else", async () => {
  const transport = jest.fn<ReturnType<Transport>, Parameters<Transport>>(async () => respond('{}'));
  const client = clientWith(transport);
  await expect(client.delete(`${path`/repositories/${'northwind'}/${'storefront-web'}`}${path`/hooks/${'..'}`}`)).rejects.toMatchObject({ kind: 'not-found' });
  await expect(client.get(path`/repositories/${'..'}/${'user'}`)).rejects.toMatchObject({ kind: 'not-found' });
  await expect(client.getText(encodeFilePath('/src/main/a/./b'))).rejects.toMatchObject({ kind: 'not-found' });
  expect(transport).not.toHaveBeenCalled();
  await client.get(path`/repositories/${'northwind'}/${'.github'}/diff/${'a..b'}`, { query: { path: '../x' } });
  expect(transport).toHaveBeenCalledTimes(1);
});

test('a reply that is not JSON is reported like any other failure', async () => {
  await expect(clientWith(async () => respond('<html>')).get('/user')).rejects.toMatchObject({ kind: 'server' });
});

test('a connection lost partway through a reply is a connection problem', async () => {
  const cut = async () => ({ ...respond(), text: () => Promise.reject(new Error('The network connection was lost.')) });
  await expect(clientWith(cut).get('/user')).rejects.toMatchObject({ kind: 'network' });
  await expect(clientWith(cut).getText('/diff')).rejects.toMatchObject({ kind: 'network' });
});

test('paging stops when the server points back at a page already read', async () => {
  const pages: Record<string, object> = {
    '/2.0/x': { values: [], next: `${API_ORIGIN}/2.0/x?page=2` },
    '/2.0/x?page=2': { values: [1], next: `${API_ORIGIN}/2.0/x?page=2` },
  };
  const transport = jest.fn(async (url: string) => respond(JSON.stringify(pages[url.replace(API_ORIGIN, '')])));
  expect(await clientWith(transport).getAll('/x', undefined, 5)).toEqual([1]);
  expect(transport).toHaveBeenCalledTimes(2);
});

test('demo mode never hands a real address to a native loader', async () => {
  const { client } = mockClient();
  await expect(client.mediaSource('/repositories/northwind/storefront-web/src/main/logo.png')).rejects.toBeInstanceOf(ApiError);
});
