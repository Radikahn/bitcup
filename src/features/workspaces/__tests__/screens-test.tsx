import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Storage } from 'expo-sqlite/kv-store';
import { Alert } from 'react-native';

import * as demo from '@/mocks/demo';
import { renderApp } from '@/test-utils';

/** Presses the named button of the next alert. */
function answerAlerts(action: string) {
  const titles: string[] = [];
  const spy = jest.spyOn(Alert, 'alert').mockImplementation((title, _message, buttons) => {
    titles.push(title ?? '');
    buttons?.find((b) => b.text === action)?.onPress?.();
  });
  return { titles, restore: () => spy.mockRestore() };
}

test('home shows the workspace and its recently updated repositories', async () => {
  await renderApp('/');
  expect(await screen.findByText('Northwind Goods')).toBeTruthy();
  expect((await screen.findAllByText('payments-api')).length).toBeGreaterThan(0);
  // One waiting for this account's review, and one it opened.
  expect((await screen.findAllByText('Apply discounts when totalling the cart')).length).toBeGreaterThan(0);
  expect(await screen.findByText('Round half to even when converting currencies')).toBeTruthy();
});

test('home counts pull requests and opens the matching list', async () => {
  await renderApp('/');
  await fireEvent.press(await screen.findByRole('link', { name: 'Created by you, 3' }));
  await waitFor(() => expect(screen).toHavePathname('/pull-requests'));
  expect(await screen.findByRole('radio', { name: 'Created by me' })).toBeChecked();
});

test('the workspace overview links onwards and switches workspace', async () => {
  await renderApp('/workspace/northwind');
  expect(await screen.findByText('Workspace settings')).toBeTruthy();
  await fireEvent.press(await screen.findByLabelText('Switch to Sam Rivera'));
  await waitFor(() => expect(screen).toHavePathname('/workspace/sam-rivera'));
  await fireEvent.press(await screen.findByLabelText('Switch to Northwind Goods'));
  await waitFor(() => expect(screen).toHavePathname('/workspace/northwind'));
});

test('a project with repositories cannot be deleted', async () => {
  await renderApp('/workspace/northwind/projects/STORE');
  expect(await screen.findByText('storefront-web')).toBeTruthy();
  expect(screen.getByText(/Only empty projects can be deleted/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Delete' })).toBeDisabled();
});

test('creating a project suggests a key and opens it', async () => {
  await renderApp('/workspace/northwind/projects/new');
  await fireEvent.changeText(await screen.findByLabelText('Name'), 'Data tools');
  await fireEvent.press(screen.getByRole('button', { name: 'Create project' }));
  await waitFor(() => expect(screen).toHavePathname('/workspace/northwind/projects/DT'));
  expect(await screen.findByText('No repositories in this project')).toBeTruthy();
});

test('members lead to a profile', async () => {
  await renderApp('/workspace/northwind/members');
  await fireEvent.press(await screen.findByText('Priya Natarajan'));
  expect(await screen.findByText('Open pull requests')).toBeTruthy();
});

test('snippets are split into mine and shared, with visibility shown', async () => {
  await renderApp('/workspace/northwind/snippets');
  expect(await screen.findByText('Retry with backoff')).toBeTruthy();
  expect(screen.queryByText('Release checklist')).toBeNull();
  await fireEvent.press(screen.getByRole('radio', { name: 'Shared with me' }));
  expect(await screen.findByText('Release checklist')).toBeTruthy();
  expect(screen.getAllByText('Private').length).toBeGreaterThan(0);
});

test('a workspace whose plan has no snippets says so', async () => {
  await renderApp('/workspace/sam-rivera/snippets');
  expect(await screen.findByText('Snippets need a paid plan')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'New snippet' })).toBeNull();
});

test('creating a snippet the plan refuses explains why', async () => {
  await renderApp('/workspace/sam-rivera/snippets/new');
  await fireEvent.changeText(await screen.findByLabelText('File 1 name'), 'a.txt');
  await fireEvent.changeText(screen.getByLabelText('File 1 contents'), 'hello');
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  await fireEvent.press(screen.getByRole('button', { name: 'Create private snippet' }));
  await waitFor(() => expect(alert.mock.calls[0]?.[1]).toMatch(/plan doesn't include/));
  alert.mockRestore();
});

test('publishing a public snippet asks first, and cancelling creates nothing', async () => {
  await renderApp('/workspace/northwind/snippets/new');
  await fireEvent.press(await screen.findByRole('radio', { name: 'Public' }));
  await fireEvent.changeText(screen.getByLabelText('File 1 name'), 'a.txt');
  await fireEvent.changeText(screen.getByLabelText('File 1 contents'), 'hello');

  const cancel = answerAlerts('Cancel');
  await fireEvent.press(screen.getByRole('button', { name: 'Create public snippet' }));
  expect(cancel.titles).toEqual(['Publish a public snippet?']);
  expect(screen).toHavePathname('/workspace/northwind/snippets/new');
  cancel.restore();

  const publish = answerAlerts('Publish publicly');
  await fireEvent.press(screen.getByRole('button', { name: 'Create public snippet' }));
  expect(await screen.findByText('This snippet is public: anyone with the link can see it.')).toBeTruthy();
  publish.restore();
});

test('a snippet shows its files and comments, and opens a file', async () => {
  await renderApp('/workspace/northwind/snippets/Kp7xQd');
  expect(await screen.findByText(/add jitter/)).toBeTruthy();
  await fireEvent.press(screen.getByText('retry.ts'));
  expect(await screen.findByText(/export async function retry/)).toBeTruthy();
});

test('deleting a snippet comment asks once', async () => {
  await renderApp('/workspace/northwind/snippets/Kp7xQd');
  await screen.findByText('Good call, I will add it.');
  const agree = answerAlerts('Delete');
  await fireEvent.press(screen.getAllByRole('button', { name: 'Delete' }).at(-1)!);
  await waitFor(() => expect(screen.queryByText('Good call, I will add it.')).toBeNull());
  expect(agree.titles).toEqual(['Delete this comment?']);
  agree.restore();
});

test('a recent search runs again, finds code and lists members', async () => {
  Storage.setItemSync('search.recent.demo', JSON.stringify(['cartReducer']));
  await renderApp('/search');
  await fireEvent.press(await screen.findByLabelText('Search for cartReducer'));
  expect(await screen.findByText('src/cart/cart.ts')).toBeTruthy();

  await fireEvent.press(screen.getByRole('radio', { name: 'Members' }));
  expect(await screen.findByText('No matching members')).toBeTruthy();
});

test('opening a result goes to it and remembers the search', async () => {
  Storage.setItemSync('search.recent.demo', JSON.stringify(['older', 'platform']));
  await renderApp('/search');
  await fireEvent.press(await screen.findByRole('radio', { name: 'Projects' }));
  await fireEvent.press(screen.getByLabelText('Search for platform'));
  await fireEvent.press(await screen.findByText('PLAT'));
  await waitFor(() => expect(screen).toHavePathname('/workspace/northwind/projects/PLAT'));
  expect(Storage.getItemSync('search.recent.demo')).toBe('["platform","older"]');
});

test.each([
  ['/workspace/northwind/snippets', '/snippets/northwind', 'No snippets of yours'],
  ['/search', '/workspaces/northwind/members', 'No matching members'],
])('%s does not say there is nothing while pages are still loading', async (screenPath, api, nothing) => {
  const real = demo.demoTransport;
  const spy = jest.spyOn(demo, 'demoTransport').mockImplementation((url, init) => {
    const [address] = url.split('?');
    if (!address.endsWith(api)) return real(url, init);
    if (url.includes('page=2')) return new Promise(() => {});
    const body = JSON.stringify({ values: [], next: `${address}?page=2` });
    return Promise.resolve({ status: 200, headers: { get: () => null }, text: async () => body });
  });
  Storage.setItemSync('search.recent.demo', JSON.stringify(['priya']));
  await renderApp(screenPath);
  if (screenPath === '/search') {
    await fireEvent.press(await screen.findByRole('radio', { name: 'Members' }));
    await fireEvent.press(await screen.findByLabelText('Search for priya'));
  }
  await waitFor(() => expect(spy.mock.calls.some(([url]) => url.includes('page=2'))).toBe(true), { timeout: 3000 });
  expect(screen.queryByText(nothing)).toBeNull();
  spy.mockRestore();
});
