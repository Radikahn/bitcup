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

describe('time limits', () => {
  const wait = (ms: number) => jest.advanceTimersByTimeAsync(ms);
  /** The value or the error, so a promise can be left to fail while the clock moves. */
  const outcome = (promise: Promise<unknown>) => {
    let settled: unknown = 'waiting';
    promise.then(
      (value) => (settled = value),
      (error: unknown) => (settled = error),
    );
    return () => settled;
  };
  const silent = () => jest.fn<ReturnType<Transport>, Parameters<Transport>>(() => new Promise(() => {}));

  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('a request nobody answers is given up and cancelled', async () => {
    const transport = silent();
    const read = outcome(clientWith(transport).get('/user'));
    const write = outcome(clientWith(transport).post('/x', {}));
    await wait(59_000);
    expect(read()).toBe('waiting');
    await wait(2_000);
    expect(read()).toMatchObject({ kind: 'network', message: expect.stringContaining('try again') });
    expect(write()).toMatchObject({ kind: 'network', message: expect.stringContaining('may have gone through') });
    expect(transport.mock.calls.map(([, init]) => init.signal!.aborted)).toEqual([true, true]);
  });

  test('a large upload gets time to be sent', async () => {
    const upload = outcome(clientWith(silent()).send('POST', '/x/downloads', new Uint8Array(20_000_000)));
    await wait(20 * 60_000);
    expect(upload()).toBe('waiting');
    await wait(10 * 60_000);
    expect(upload()).toBeInstanceOf(ApiError);
  });

  /** A reply whose pieces arrive every 20 seconds, and which stops arriving after `count` of them. */
  const trickle = (count: number, end: boolean) => {
    let sent = 0;
    const read = async () => {
      if (sent === count) return end ? { done: true } : new Promise<never>(() => {});
      await new Promise((resolve) => setTimeout(resolve, 20_000));
      return { done: false, value: new TextEncoder().encode('é\uFEFF').subarray(sent % 5, (sent++ % 5) + 1) };
    };
    return jest.fn(async () => ({ ...respond(), body: { getReader: () => ({ read }) } }));
  };

  test('a slow reply is read to the end as long as it keeps arriving', async () => {
    const log = outcome(clientWith(trickle(15, true)).getText('/log'));
    await wait(299_000);
    expect(log()).toBe('waiting');
    await wait(2_000);
    expect(log()).toBe('é\uFEFFé\uFEFFé\uFEFF');
  });

  test('a reply that stops arriving is given up', async () => {
    const log = outcome(clientWith(trickle(2, false)).getText('/log'));
    await wait(69_000);
    expect(log()).toBe('waiting');
    await wait(2_000);
    expect(log()).toMatchObject({ kind: 'network' });
  });

  test('leaving a screen still cancels its request', async () => {
    const leave = new AbortController();
    const transport = jest.fn<ReturnType<Transport>, Parameters<Transport>>(
      (_url, { signal }) => new Promise((_, reject) => signal!.addEventListener('abort', () => reject(new Error('Aborted')))),
    );
    const request = outcome(clientWith(transport).get('/user', { signal: leave.signal }));
    await wait(1_000);
    leave.abort();
    await wait(0);
    expect(request()).toMatchObject({ message: 'Aborted' });
    expect(jest.getTimerCount()).toBe(0);
  });
});
