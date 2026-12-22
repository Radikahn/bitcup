import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { API_ORIGIN, type Transport } from '@/api/client';
import * as demo from '@/mocks/demo';
import { renderApp } from '@/test-utils';

const SETTINGS = '/repo/northwind/storefront-web/pipelines/settings';
const API = `${API_ORIGIN}/2.0/repositories/northwind/storefront-web`;
const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const reply = (status: number, body: unknown) => ({ status, headers: { get: () => null }, text: async () => JSON.stringify(body) });

let titles: (string | null | undefined)[];
let writes: { method: string; url: string; body?: any }[];
/** Answers instead of the sample server when it returns something. */
let intercept: (method: string, url: string) => ReturnType<Transport> | undefined;
const real = demo.demoTransport;

beforeEach(() => {
  jest.useFakeTimers();
  titles = [];
  writes = [];
  intercept = () => undefined;
  jest.spyOn(Alert, 'alert').mockImplementation((title, _message, buttons) => {
    titles.push(title);
    buttons?.at(-1)?.onPress?.();
  });
  jest.spyOn(demo, 'demoTransport').mockImplementation((url, init) => {
    const readable = decodeURIComponent(url);
    if (init.method !== 'GET') writes.push({ method: init.method, url: readable, body: init.body && JSON.parse(init.body as string) });
    return intercept(init.method, readable) ?? real(url, init);
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('a schedule that was turned off still looks off when it is opened again', async () => {
  await renderApp(`${SETTINGS}/schedules`);
  await wait(500);
  const open = async () => {
    await fireEvent.press(screen.getByRole('link', { name: /^Every day at 02:00 UTC/ }));
    await wait(500);
  };
  await open();
  await fireEvent(screen.getByRole('switch', { name: 'On' }), 'valueChange', false);
  // A second change could overtake the first on its way to Bitbucket.
  expect(screen.getByRole('switch', { name: 'On' })).toBeDisabled();
  await wait(500);
  await act(() => router.back());
  await wait(500);
  await fireEvent.press(screen.getByRole('link', { name: /^Every day at 02:00 UTC.*off$/ }));
  await wait(20);
  expect(screen.getByRole('switch', { name: 'On' }).props.value).toBe(false);
});

test("replacing the SSH key says what it breaks first, because the old one can't be recovered", async () => {
  await renderApp(`${SETTINGS}/ssh`);
  await wait(500);
  await fireEvent.press(button('Replace key pair'));
  await fireEvent.changeText(screen.getByLabelText('Public key'), 'ssh-ed25519 AAAA new');
  await fireEvent.changeText(screen.getByLabelText('Private key'), 'private');
  jest.mocked(Alert.alert).mockImplementationOnce((title, _message, buttons) => {
    titles.push(title);
    buttons?.[0].onPress?.();
  });
  await fireEvent.press(button('Save'));
  await wait(500);
  expect(titles).toEqual(['Replace the SSH key?']);
  expect(writes).toEqual([]);
  await fireEvent.press(button('Save'));
  await wait(500);
  expect(writes).toHaveLength(1);
});

test("a host whose name looks like a key type still sends the right key", async () => {
  await renderApp(`${SETTINGS}/ssh`);
  await wait(500);
  await fireEvent.press(button('Add host'));
  await fireEvent.changeText(screen.getByLabelText('Host name'), 'ssh-eu.example');
  await fireEvent.changeText(screen.getByLabelText('Host public key'), 'ssh-eu.example ssh-ed25519 AAAAC3Nz');
  await fireEvent.press(screen.getAllByRole('button', { name: 'Add host' }).at(-1)!);
  await wait(500);
  expect(writes[0].body.public_key).toEqual({ key_type: 'ssh-ed25519', key: 'AAAAC3Nz' });
});

test('caches that were cleared before a failure leave the list', async () => {
  await renderApp(`${SETTINGS}/caches`);
  await wait(500);
  intercept = (method, url) => (method === 'DELETE' && url.endsWith('name=node') ? Promise.resolve(reply(400, {})) : undefined);
  await fireEvent.press(button('Clear all caches'));
  await wait(1000);
  expect(titles).toEqual(['Clear all caches?', "Couldn't clear the caches"]);
  expect(screen.queryByText('bun')).toBeNull();
  expect(screen.getByText('node')).toBeTruthy();
});

test("turning a runner off keeps labels that were changed since the list loaded", async () => {
  await renderApp(`${SETTINGS}/runners`);
  await wait(500);
  const answer = real(`${API}/pipelines-config/runners`, { method: 'GET', headers: {} });
  await wait(200);
  const [runner] = JSON.parse(await (await answer).text()).values;
  void real(`${API}/pipelines-config/runners/${encodeURIComponent(runner.uuid)}`, {
    method: 'PUT',
    headers: {},
    body: JSON.stringify({ name: 'office-mac', labels: ['self.hosted', 'macos', 'staging-only'] }),
  });
  await wait(200);
  await fireEvent.press(button(/^office-mac-mini/));
  await fireEvent.press(button('Disable runner'));
  await wait(1000);
  expect(writes[0].body).toEqual({ name: 'office-mac', labels: ['self.hosted', 'macos', 'staging-only'], state: { status: 'DISABLED' } });
  expect(button('office-mac, Disabled, labels self.hosted, macos, staging-only')).toBeTruthy();
});

test.each(['variables', 'runners'])('someone who may not see %s is told why', async (page) => {
  intercept = () => Promise.resolve(reply(403, { error: { message: 'Forbidden', detail: 'Response Summary: HttpResponseSummary{…}' } }));
  await renderApp(`${SETTINGS}/${page}`);
  await wait(500);
  expect(screen.getByText('You need admin access to this repository to see this. Ask one of its admins.')).toBeTruthy();
  expect(screen.queryByText('Forbidden')).toBeNull();
});

test("an environment whose recent deployments failed isn't called empty", async () => {
  jest.mocked(demo.demoTransport).mockImplementation(async (url, init) => {
    const response = await real(url, init);
    if (!url.includes('/deployments?')) return response;
    const page = JSON.parse(await response.text());
    for (const deployment of page.values) deployment.state = { ...deployment.state, name: 'COMPLETED', status: { name: 'FAILED' } };
    return reply(200, page);
  });
  await renderApp('/repo/northwind/storefront-web/deployments');
  await wait(1000);
  expect(screen.getByRole('link', { name: 'Production, No successful deployment lately' })).toBeTruthy();
});
