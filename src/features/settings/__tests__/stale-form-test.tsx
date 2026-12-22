import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { API_ORIGIN } from '@/api/client';
import * as demo from '@/mocks/demo';
import { renderApp } from '@/test-utils';

// Whole journeys through several screens.
jest.setTimeout(20_000);

const API = `${API_ORIGIN}/2.0`;
/** Someone else, on another device. */
const elsewhere = async (method: string, path: string, body?: object) => {
  const answer = demo.demoTransport(API + path, { method, headers: {}, body: body && JSON.stringify(body) });
  // The router's test renderer runs on fake timers, and the sample server takes a moment.
  await act(() => jest.advanceTimersByTimeAsync(200));
  return JSON.parse((await (await answer).text()) || 'null');
};
const press = async (name: string) => fireEvent.press(await screen.findByRole('button', { name }));

let alert: jest.SpyInstance;
beforeEach(() => {
  alert = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons) => buttons?.at(-1)?.onPress?.());
});
afterEach(() => alert.mockRestore());

test('a webhook changed elsewhere since it was last opened is not saved over', async () => {
  await renderApp('/repo/northwind/storefront-web/settings/webhooks');
  const hooks = '/repositories/northwind/storefront-web/hooks';
  const [hook] = (await elsewhere('GET', hooks)).values;
  const own = `${hooks}/${encodeURIComponent(hook.uuid)}`;

  await fireEvent.press(await screen.findByText('Chat notifications'));
  await screen.findByLabelText('URL');
  await act(() => router.back());
  await elsewhere('PUT', own, { ...hook, url: 'https://new.example.com/hook', events: ['repo:push'] });

  await fireEvent.press(await screen.findByText('Chat notifications'));
  await waitFor(() => expect(screen.getByLabelText('URL').props.value).toBe('https://new.example.com/hook'));
  await fireEvent.changeText(screen.getByLabelText('Description'), 'Renamed');
  await press('Save');
  await waitFor(() => expect(screen).toHavePathname('/repo/northwind/storefront-web/settings/webhooks'));
  expect(await elsewhere('GET', own)).toMatchObject({ description: 'Renamed', url: 'https://new.example.com/hook', events: ['repo:push'] });
});

test('a project renamed elsewhere keeps its new name when its description is edited', async () => {
  await renderApp('/workspace/northwind/projects/STORE');
  await screen.findByText('storefront-web');
  const project = await elsewhere('GET', '/workspaces/northwind/projects/STORE');
  await elsewhere('PUT', '/workspaces/northwind/projects/STORE', { ...project, name: 'Shop' });

  await press('Edit');
  await waitFor(() => expect(screen.getByLabelText('Name').props.value).toBe('Shop'));
  await fireEvent.changeText(screen.getByLabelText('Description'), 'All of it');
  await press('Save');
  await waitFor(() => expect(screen).toHavePathname('/workspace/northwind/projects/STORE'));
  expect(await elsewhere('GET', '/workspaces/northwind/projects/STORE')).toMatchObject({ name: 'Shop', description: 'All of it' });
});

test('a webhook that cannot be loaded again is not edited from the copy seen earlier', async () => {
  const real = demo.demoTransport;
  const refusal = { status: 403, headers: { get: () => null }, text: async () => '{"type":"error","error":{"message":"No"}}' };
  let refuse = false;
  const transport = jest.spyOn(demo, 'demoTransport').mockImplementation(async (url, init) => (refuse && /hooks\/[^/]+$/.test(url) ? refusal : real(url, init)));
  await renderApp('/repo/northwind/storefront-web/settings/webhooks');
  await fireEvent.press(await screen.findByText('Chat notifications'));
  await screen.findByLabelText('URL');
  await act(() => router.back());

  refuse = true;
  await fireEvent.press(await screen.findByText('Chat notifications'));
  const retry = await screen.findByRole('button', { name: 'Try again' });
  expect(screen.queryByLabelText('URL')).toBeNull();

  refuse = false;
  await fireEvent.press(retry);
  expect(await screen.findByLabelText('URL')).toBeTruthy();
  transport.mockRestore();
});
