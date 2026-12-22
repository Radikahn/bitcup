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

let alerts: { title?: string | null; message?: string | null }[];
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

test("a pull request pipeline never runs a fork's pull request from a branch of the same name", async () => {
  const repository = (full_name: string) => ({ full_name });
  const pr = (id: number, from: string) => ({
    id,
    title: `From ${from}`,
    source: { branch: { name: 'main' }, commit: { hash: 'aaa' }, repository: repository(from) },
    destination: { branch: { name: 'release' }, commit: { hash: 'bbb' }, repository: repository('northwind/storefront-web') },
  });
  intercept = (method, url) =>
    method === 'GET' && url.includes('/pullrequests?') && url.includes('source.branch.name')
      ? Promise.resolve(reply(200, { values: [pr(9, 'stranger/storefront-web'), pr(8, 'northwind/storefront-web')] }))
      : undefined;
  await renderApp(`${WEB}/pipelines/run?ref=main`);
  await wait(1000);
  await press(/^Pull request pipeline/);
  await wait(500);
  expect(screen.getByText('Runs for pull request #8: From northwind/storefront-web')).toBeTruthy();
  await press('Run pipeline');
  await wait(500);
  expect(writes()[0].body.target.pullrequest).toEqual({ id: '8' });
});

test('a run whose answer never arrived is not reported as not started', async () => {
  await renderApp(`${WEB}/pipelines/run?ref=main`);
  await wait(1000);
  intercept = (method) => (method === 'POST' ? Promise.reject(new TypeError('Network request failed')) : undefined);
  await press('Run pipeline');
  await wait(500);
  expect(alerts.at(-1)).toEqual({ title: "Couldn't confirm the run", message: expect.stringMatching(/may have started.*list of runs/) });
});

test("a pull request's run with variables runs on the pull request again, and says they're left out", async () => {
  const target = {
    type: 'pipeline_pullrequest_target',
    source: 'feature/cart-discounts',
    destination: 'main',
    commit: { type: 'commit', hash: 'a'.repeat(40) },
    destination_commit: { hash: 'b'.repeat(40) },
    pullrequest: { id: 5 },
    selector: { type: 'pull-requests', pattern: '**' },
  };
  const run = { type: 'pipeline', uuid: '{run}', build_number: 90, target, has_variables: true, created_on: '2026-01-01T00:00:00Z', state: { name: 'COMPLETED', result: { name: 'FAILED' } } };
  intercept = (method, url) => (method === 'GET' && url.endsWith('/pipelines/90') ? Promise.resolve(reply(200, run)) : undefined);
  await renderApp(`${WEB}/pipelines/90`);
  await wait(500);
  await press('Run again');
  await wait(100);
  expect(alerts.at(-1)!.message).toContain("variables it was given aren't used again");
  expect(writes()[0].body.target).toMatchObject({ type: 'pipeline_pullrequest_target', pullrequest: { id: 5 } });
});

test('running a custom pipeline again says which one', async () => {
  await renderApp(`${WEB}/pipelines`);
  await wait(500);
  // The sample repository's nightly audit.
  await fireEvent.press(screen.getByText('#40 main'));
  await wait(500);
  agree = false;
  await press('Run again');
  expect(alerts.at(-1)!.message).toContain('Custom: nightly-audit');
  expect(writes()).toEqual([]);
});
