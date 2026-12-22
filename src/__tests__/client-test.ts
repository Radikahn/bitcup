import type { Transport, TransportResponse } from '@/api/client';
import { clientWith } from '@/test-utils';

const respond = (body = '', status = 200): TransportResponse => ({ status, headers: { get: () => null }, text: async () => body });

test("requests use neither the system's cache nor its cookies, which accounts share", async () => {
  const transport = jest.fn<ReturnType<Transport>, Parameters<Transport>>(async () => respond('{}'));
  await clientWith(transport).get('/user');
  expect(transport.mock.calls[0][1]).toMatchObject({ credentials: 'omit', headers: { 'Cache-Control': 'no-store' } });
});
