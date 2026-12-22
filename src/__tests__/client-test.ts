import { encodeFilePath, path, type Transport, type TransportResponse } from '@/api/client';
import { clientWith } from '@/test-utils';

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
