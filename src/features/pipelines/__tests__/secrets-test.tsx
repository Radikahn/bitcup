import { MutationCache } from '@tanstack/react-query';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { renderApp } from '@/test-utils';

const WEB = '/repo/northwind/storefront-web';
const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

/** Everything the finished writes still hold on to. */
const caches = new Set<MutationCache>();
const build = MutationCache.prototype.build;
jest.spyOn(MutationCache.prototype, 'build').mockImplementation(function (this: MutationCache, ...args) {
  caches.add(this);
  return build.apply(this, args) as never;
});
const remembered = () => JSON.stringify([...caches].flatMap((cache) => cache.getAll().map((m) => m.state)));

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons?.at(-1)?.onPress?.());
});
afterEach(() => jest.useRealTimers());

test('a secured variable is forgotten once its form closes', async () => {
  await renderApp(`${WEB}/pipelines/settings/variables`);
  await wait(500);
  await fireEvent.press(screen.getByRole('button', { name: 'Add variable' }));
  await fireEvent.changeText(screen.getByLabelText('Name'), 'API_KEY');
  await fireEvent.changeText(screen.getByLabelText('Value'), 'hunter2');
  await fireEvent(screen.getByRole('switch', { name: 'Secured' }), 'valueChange', true);
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await wait(1000);
  expect(screen.getByRole('button', { name: 'Edit variable API_KEY, secured' })).toBeTruthy();
  expect(remembered()).not.toContain('hunter2');
});

test("a new runner's secret is forgotten once it has been shown", async () => {
  await renderApp(`${WEB}/pipelines/settings/runners`);
  await wait(500);
  await fireEvent.press(screen.getByRole('button', { name: 'Add runner' }));
  await fireEvent.changeText(screen.getByLabelText('Name'), 'spare');
  await fireEvent.press(screen.getAllByRole('button', { name: 'Add runner' }).at(-1)!);
  await wait(500);
  expect(screen.getByText('demo-secret-shown-once')).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await wait(500);
  expect(remembered()).not.toContain('demo-secret-shown-once');
});

test('a webhook secret is forgotten once it is saved', async () => {
  await renderApp(`${WEB}/settings/webhooks`);
  await wait(500);
  await fireEvent.press(screen.getByText('Chat notifications'));
  await wait(500);
  await fireEvent.changeText(screen.getByLabelText('New secret'), 'hook-hunter2');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await wait(2000);
  expect(screen).toHavePathname(`${WEB}/settings/webhooks`);
  expect(remembered()).not.toContain('hook-hunter2');
});
