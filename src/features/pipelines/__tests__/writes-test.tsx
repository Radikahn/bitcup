/** What the screens send, and what they say before sending it. */
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

import type { Transport } from '@/api/client';
import * as demo from '@/mocks/demo';
import { renderApp } from '@/test-utils';

const WEB = '/repo/northwind/storefront-web';
const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));
const press = (name: string | RegExp) => fireEvent.press(screen.getByRole('button', { name }));
const reply = (status: number, body: unknown) => ({ status, headers: { get: () => null }, text: async () => JSON.stringify(body) });

let alerts: { title: string; message?: string }[];
let requests: { method: string; url: string; body?: any }[];
/** Answers instead of the sample server when it returns something. */
let intercept: (method: string, url: string, body: any) => ReturnType<Transport> | undefined;
/** Whether alerts are agreed to. */
let agree: boolean;

beforeEach(() => {
  jest.useFakeTimers();
  alerts = [];
  requests = [];
  agree = true;
  intercept = () => undefined;
  jest.spyOn(Alert, 'alert').mockImplementation((title, message, buttons) => {
    alerts.push({ title, message });
    buttons?.at(agree ? -1 : 0)?.onPress?.();
  });
  const real = demo.demoTransport;
  jest.spyOn(demo, 'demoTransport').mockImplementation((url, init) => {
    const body = typeof init.body === 'string' ? JSON.parse(init.body) : undefined;
    requests.push({ method: init.method, url: decodeURIComponent(url), body });
    return intercept(init.method, decodeURIComponent(url), body) ?? real(url, init);
  });
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});
const writes = () => requests.filter((r) => r.method !== 'GET');

test('a half-typed commit cannot start the commit chosen before it', async () => {
  await renderApp(`${WEB}/pipelines/run?ref=main`);
  await wait(1000);
  const [, hash] = /At (\w{7})/.exec(screen.getByText(/^At \w{7}$/).props.children)!;
  await fireEvent.press(screen.getByRole('radio', { name: 'Commit' }));
  await fireEvent.changeText(screen.getByLabelText('Commit hash'), hash);
  await fireEvent(screen.getByLabelText('Commit hash'), 'submitEditing');
  await wait(1000);
  expect(screen.getByRole('button', { name: 'Run pipeline' })).toBeTruthy();

  // Tapping a button doesn't take focus from the field, so nothing has told the form about this yet.
  await fireEvent.changeText(screen.getByLabelText('Commit hash'), 'abcdef0');
  expect(screen.queryByRole('button', { name: 'Run pipeline' })).toBeNull();
});
