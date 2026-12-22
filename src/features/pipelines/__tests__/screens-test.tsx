import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert, AppState, type AppStateStatus } from 'react-native';

import { MockServer } from '@/mocks/server';
import { renderApp } from '@/test-utils';

const WEB = '/repo/northwind/storefront-web';

/** Every request the demo server answers, so tests can see what the screens ask for. */
let requests: string[] = [];
const handle = MockServer.prototype.handle;
jest.spyOn(MockServer.prototype, 'handle').mockImplementation(function (this: MockServer, ...args) {
  requests.push(`${args[0]} ${args[1].replace('https://api.bitbucket.org/2.0', '')}`);
  return handle.apply(this, args);
});
const listCalls = () => requests.filter((r) => r.startsWith('GET /repositories/northwind/storefront-web/pipelines?')).length;

// Home is mounted underneath and listens too.
const listeners = new Set<(state: AppStateStatus) => void>();
const appState = (state: AppStateStatus) => listeners.forEach((listener) => listener(state));
jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
  const heard = listener as (state: AppStateStatus) => void;
  listeners.add(heard);
  return { remove: () => listeners.delete(heard) } as unknown as ReturnType<typeof AppState.addEventListener>;
});

/** Presses the confirming button of the next alert. */
const confirmNext = () =>
  jest.spyOn(Alert, 'alert').mockImplementationOnce((_title, _message, buttons) => buttons?.[buttons.length - 1].onPress?.());

const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  jest.useFakeTimers();
  requests = [];
  AppState.currentState = 'active';
});
afterEach(() => jest.useRealTimers());

test('the list shows runs newest first and filters by status', async () => {
  await renderApp(`${WEB}/pipelines`);
  await wait(500);
  expect(screen.getByText('#46 main')).toBeTruthy();
  expect(screen.getByText('#44 feature/cart-discounts')).toBeTruthy();

  await fireEvent.press(screen.getByRole('radio', { name: 'Failed' }));
  await wait(500);
  expect(screen.getByText('#44 feature/cart-discounts')).toBeTruthy();
  expect(screen.queryByText('#46 main')).toBeNull();
  expect(requests.some((r) => r.includes('status=FAILED'))).toBe(true);
});

test('the list refreshes while something runs, stops in the background and stops when nothing runs', async () => {
  await renderApp(`${WEB}/pipelines`);
  await wait(500);
  const atStart = listCalls();
  await wait(11_000);
  expect(listCalls()).toBeGreaterThanOrEqual(atStart + 2);

  await act(async () => {
    AppState.currentState = 'background';
    appState('background');
  });
  const inBackground = listCalls();
  await wait(20_000);
  expect(listCalls()).toBe(inBackground);

  // Back again: one catch-up refresh. By now the run has reached its manual step, so polling ends.
  await act(async () => {
    AppState.currentState = 'active';
    appState('active');
  });
  await wait(120_000);
  const settled = listCalls();
  expect(settled).toBeGreaterThan(inBackground);
  await wait(30_000);
  expect(listCalls()).toBe(settled);
});

test('leaving the screen stops the refreshing', async () => {
  await renderApp(`${WEB}/pipelines`);
  await wait(500);
  await act(() => router.push(`${WEB}/pipelines/settings` as never));
  await wait(500);
  const away = listCalls();
  await wait(20_000);
  expect(listCalls()).toBe(away);
});

test('a manual step can be started after confirming, and the run goes on', async () => {
  await renderApp(`${WEB}/pipelines`);
  await wait(500);
  await fireEvent.press(screen.getByRole('radio', { name: 'Waiting' }));
  await wait(500);
  await fireEvent.press(screen.getAllByText('#43 main')[0]);
  await wait(500);
  confirmNext();
  await fireEvent.press(screen.getByRole('button', { name: 'Start Deploy to production' }));
  await wait(30_000);
  expect(screen.queryByRole('button', { name: 'Start Deploy to production' })).toBeNull();
  expect(screen.getByRole('link', { name: /Deploy to production, Passed, manual step/ })).toBeTruthy();
});

test('a running pipeline can be stopped, after confirming', async () => {
  await renderApp(`${WEB}/pipelines/run`);
  await wait(1000);
  confirmNext();
  await fireEvent.press(screen.getByRole('button', { name: 'Run pipeline' }));
  await wait(1000);
  expect(screen).toHavePathname(expect.stringMatching(/pipelines\/%7B|pipelines\/\{/));
  confirmNext();
  await fireEvent.press(screen.getByRole('button', { name: 'Stop pipeline' }));
  await wait(2000);
  expect(screen.getByRole('button', { name: 'Run again' })).toBeTruthy();
});

test('a failed run leads to its log, its failing test and its report', async () => {
  await renderApp(`${WEB}/pipelines`);
  await wait(500);
  await fireEvent.press(screen.getByRole('radio', { name: 'Failed' }));
  await wait(500);
  await fireEvent.press(screen.getByText('#44 feature/cart-discounts'));
  await wait(500);
  expect(screen.getByText('Unit tests')).toBeTruthy();
  await fireEvent.press(screen.getByRole('link', { name: /^Test, Failed/ }));
  await wait(1000);
  expect(screen.getByLabelText('Search log')).toBeTruthy();
  await fireEvent.press(screen.getByRole('radio', { name: 'Tests (1 failed)' }));
  await wait(1000);
  // Each failed case asks for its reason once it is on screen.
  await wait(500);
  expect(screen.getByText('fixed discounts apply before percentages')).toBeTruthy();
  expect(screen.getByText(/expected 8000 to be 8100/)).toBeTruthy();
});

test('a build number opens the run, and its steps still lead to their logs', async () => {
  await renderApp(`${WEB}/pipelines/44`);
  await wait(500);
  expect(screen.getByRole('button', { name: 'Run again' })).toBeTruthy();
  await fireEvent.press(screen.getByRole('link', { name: /^Test, Failed/ }));
  await wait(1000);
  expect(screen.getByLabelText('Search log')).toBeTruthy();
});

test("a pull request's build opens in the app", async () => {
  await renderApp(`${WEB}/pull-requests/5`);
  await wait(1500);
  await fireEvent.press(screen.getByRole('link', { name: /Pipeline #44/ }));
  await wait(500);
  expect(screen).toHavePathname('/repo/northwind/storefront-web/pipelines/44');
});

test('a workspace variable is not added to a repository list that is still loaded', async () => {
  await renderApp(`${WEB}/pipelines/settings/variables`);
  await wait(500);
  await act(() => router.push('/workspace/northwind/settings/pipelines/variables' as never));
  await wait(500);
  await fireEvent.press(screen.getByRole('button', { name: 'Add variable' }));
  await fireEvent.changeText(screen.getByLabelText('Name'), 'EVERYWHERE');
  await fireEvent.changeText(screen.getByLabelText('Value'), 'yes');
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await wait(500);
  expect(screen.getByRole('button', { name: 'Edit variable EVERYWHERE' })).toBeTruthy();
  await act(() => router.back());
  await wait(100);
  expect(screen.getByRole('button', { name: /^Edit variable API_URL/ })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Edit variable EVERYWHERE' })).toBeNull();
});

test('pipelines that were never set up say so and can be turned on', async () => {
  await renderApp('/repo/northwind/infrastructure/pipelines');
  await wait(500);
  expect(screen.getByText("Pipelines isn't set up")).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Turn on Pipelines' }));
  await wait(500);
  expect(screen.queryByText("Pipelines isn't set up")).toBeNull();
});

test('a secured variable is saved without ever showing its value again', async () => {
  await renderApp(`${WEB}/pipelines/settings/variables`);
  await wait(500);
  await fireEvent.press(screen.getByRole('button', { name: 'Add variable' }));
  await fireEvent.changeText(screen.getByLabelText('Name'), 'API_KEY');
  await fireEvent.changeText(screen.getByLabelText('Value'), 'hunter2');
  await fireEvent(screen.getByRole('switch', { name: 'Secured' }), 'valueChange', true);
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await wait(500);
  expect(screen.getByRole('button', { name: 'Edit variable API_KEY, secured' })).toBeTruthy();
  expect(screen.queryByText('hunter2')).toBeNull();
});

test('environments show what is deployed, and a duplicate name is explained', async () => {
  await renderApp(`${WEB}/deployments`);
  await wait(1500);
  expect(screen.getByRole('link', { name: /^Production, #\d+ · \w{7}/ })).toBeTruthy();

  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await fireEvent.press(screen.getByRole('button', { name: 'New environment' }));
  await fireEvent.changeText(screen.getByLabelText('Name'), 'Staging');
  await fireEvent.press(screen.getByRole('button', { name: 'Create environment' }));
  await waitFor(() => expect(alert).toHaveBeenCalledWith("Couldn't create the environment", expect.stringContaining('not unique')));
  alert.mockRestore();
});

test('an environment name Bitbucket would refuse is explained beside the field', async () => {
  await renderApp(`${WEB}/deployments`);
  await fireEvent.press(await screen.findByRole('button', { name: 'New environment' }));
  await fireEvent.changeText(screen.getByLabelText('Name'), 'Größe');
  expect(screen.getByText(/Use only letters A to Z/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Create environment' })).toBeDisabled();
});

test('an environment can be deleted from its own screen, after confirming', async () => {
  await renderApp(`${WEB}/deployments`);
  await wait(1500);
  await fireEvent.press(screen.getByRole('link', { name: /^Test,/ }));
  await wait(1000);
  confirmNext();
  await fireEvent.press(screen.getByRole('button', { name: 'Delete environment' }));
  await wait(2000);
  expect(screen.queryByRole('link', { name: /^Test,/ })).toBeNull();
  expect(screen.getByRole('link', { name: /^Staging,/ })).toBeTruthy();
});
