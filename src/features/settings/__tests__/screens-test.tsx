import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert, type AlertButton } from 'react-native';

import { ApiError } from '@/api/errors';
import * as demo from '@/mocks/demo';
import { renderApp } from '@/test-utils';
import { isRoleDenied } from '../gate';

const REPO = '/repo/northwind/storefront-web/settings';

let alerts: { title?: string | null; message?: string | null; buttons?: AlertButton[] }[];
let requests: { method: string; url: string; body?: unknown }[];
beforeEach(() => {
  alerts = [];
  requests = [];
  jest.spyOn(Alert, 'alert').mockImplementation((title, message, buttons) => void alerts.push({ title, message, buttons }));
  const real = demo.demoTransport;
  jest.spyOn(demo, 'demoTransport').mockImplementation((url, init) => {
    requests.push({ method: init.method, url, body: init.body });
    return real(url, init);
  });
});
afterEach(() => jest.restoreAllMocks());

const writes = () => requests.filter((r) => r.method !== 'GET');
const answer = async (text: string) => act(async () => alerts.at(-1)!.buttons!.find((b) => b.text === text)!.onPress!());
const press = async (text: string) => fireEvent.press(await screen.findByText(text));

test('a pasted private key is dropped, refused loudly and never sent', async () => {
  await renderApp(`${REPO}/access-keys/add`);
  await fireEvent.changeText(await screen.findByLabelText('Public key'), '-----BEGIN OPENSSH PRIVATE KEY-----\nabc');
  expect(alerts.at(-1)!.title).toBe("That's a private key");
  expect(screen.getByLabelText('Public key').props.value).toBe('');
  await press('Add key');
  expect(writes()).toEqual([]);
});

test('a private key pasted into the name field is refused too', async () => {
  await renderApp('/account/keys/add?kind=gpg');
  await fireEvent.changeText(await screen.findByLabelText('Name'), '-----BEGIN PGP PRIVATE KEY BLOCK-----');
  expect(screen.getByLabelText('Name').props.value).toBe('');
  expect(writes()).toEqual([]);
});

test('lowering your own access warns that you may lock yourself out', async () => {
  await renderApp(`${REPO}/permissions`);
  await press('Sam Rivera');
  await press('Read');
  await press('Save');
  expect(alerts.at(-1)!.message).toContain('This is your own access');
  await answer('Cancel');
  expect(writes()).toEqual([]);
});

test('removing someone names them and the repository before doing it', async () => {
  await renderApp(`${REPO}/permissions`);
  await press('Jonas Lindqvist');
  await press('Remove access');
  expect(alerts.at(-1)).toMatchObject({ title: 'Remove Jonas Lindqvist?' });
  expect(alerts.at(-1)!.message).toContain('northwind/storefront-web');
  expect(alerts.at(-1)!.message).not.toContain('your own access');
  await answer('Remove access');
  await waitFor(() => expect(writes()).toHaveLength(1));
  expect(writes()[0]).toMatchObject({ method: 'DELETE' });
});

test('giving someone new access names them, even when Bitbucket has no entry for them yet', async () => {
  const spy = jest.mocked(demo.demoTransport);
  const serve = spy.getMockImplementation()!;
  spy.mockImplementation(async (url, init) =>
    init.method === 'GET' && url.includes('/permissions-config/users/')
      ? { status: 404, headers: { get: () => null }, text: async () => '' }
      : serve(url, init),
  );
  await renderApp(`${REPO}/permissions/add?type=users`);
  await press('Priya Natarajan');
  await press('Give access');
  expect(alerts.at(-1)!.title).toBe('Give Priya Natarajan Read access?');
  await answer('Cancel');
  expect(writes()).toEqual([]);
});

test('limiting pushes without including yourself warns first', async () => {
  await renderApp(`${REPO}/branch-restrictions/new`);
  await press('Limit who can push');
  await fireEvent.changeText(screen.getByLabelText('Branch pattern'), 'release/*');
  await press('Add restriction');
  expect(alerts.at(-1)!.message).toContain("You aren't on the allowed list");
  await answer('Add');
  await waitFor(() => expect(writes()).toHaveLength(1));
  expect(JSON.parse(writes()[0].body as string)).toEqual({ kind: 'push', branch_match_kind: 'glob', pattern: 'release/*', users: [], groups: [] });
});

test('restrictions are grouped by branch and described in words', async () => {
  await renderApp(`${REPO}/branch-restrictions`);
  expect(await screen.findByText('main')).toBeTruthy();
  expect(screen.getByText('Release branches')).toBeTruthy();
  expect(screen.getByText('Approvals needed: 1')).toBeTruthy();
  expect(screen.getByText(/Merge checks here only warn/)).toBeTruthy();
});

test('saving a plain HTTP webhook asks first', async () => {
  await renderApp(`${REPO}/webhooks/new`);
  await fireEvent.changeText(await screen.findByLabelText('URL'), 'http://ci.example.com');
  await fireEvent(await screen.findByLabelText('Repository: Push'), 'valueChange', true);
  await press('Add webhook');
  expect(alerts.at(-1)!.title).toBe('Send without encryption?');
  await answer('Cancel');
  expect(writes()).toEqual([]);
  // The event list is public and Bitbucket refuses API tokens on it.
  expect(requests.some((r) => r.url.includes('/hook_events/repository'))).toBe(true);
});

test.each([
  [REPO, 'Branch restrictions'],
  ['/workspace/northwind/projects/STORE/settings', 'Default reviewers'],
  ['/workspace/northwind/settings', 'Storefront'],
  ['/account/keys', 'MacBook Pro'],
  [`${REPO}/branching-model`, 'Inherit from project'],
  [`${REPO}/default-reviewers`, 'From project'],
  ['/workspace/northwind/projects/STORE/settings/access-keys', 'Release pipeline'],
  ['/workspace/northwind/settings/webhooks', 'Audit log'],
])('%s shows its content', async (url, content) => {
  await renderApp(url);
  expect(await screen.findByText(content)).toBeTruthy();
});

test('a missing token scope is not mistaken for a missing admin role', () => {
  expect(isRoleDenied(new ApiError('forbidden', 'no', 403))).toBe(true);
  expect(isRoleDenied(new ApiError('forbidden', 'no', 403, {}, ['repository:admin']))).toBe(false);
});

test('someone without admin rights gets an explanation, not an error', async () => {
  jest.spyOn(demo, 'demoTransport').mockImplementation(async () => ({
    status: 403,
    headers: { get: () => null },
    text: async () => JSON.stringify({ type: 'error', error: { message: 'Access denied' } }),
  }));
  await renderApp(REPO);
  expect(await screen.findByText('Admin access needed')).toBeTruthy();
  expect(screen.queryByText('Try again')).toBeNull();
});

test.each([
  ['/workspace/northwind/projects/STORE/settings/access-keys', /^Delete /],
  [`${REPO}/default-reviewers`, /^Remove /],
  ['/account/keys?kind=gpg', /^Delete /],
])('VoiceOver can reach the delete buttons on %s', async (screenPath, name) => {
  await renderApp(screenPath);
  if (screenPath.startsWith('/account')) await press('GPG');
  const [button] = await screen.findAllByRole('button', { name });
  // iOS doesn't look inside an accessible element.
  for (let around = button.parent; around; around = around.parent) expect(around.props.accessible).not.toBe(true);
});
