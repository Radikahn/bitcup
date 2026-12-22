import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { MockServer } from '@/mocks/server';
import { renderApp } from '@/test-utils';

jest.setTimeout(30_000);
jest.useFakeTimers();

const handle = MockServer.prototype.handle;
let offline = false;
jest.spyOn(MockServer.prototype, 'handle').mockImplementation(function (this: MockServer, ...args) {
  if (offline) throw new TypeError('Network request failed');
  return handle.apply(this, args);
});
const pass = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

test('a list opened without a connection says so, and loads once it is back', async () => {
  await renderApp('/');
  await pass(2000);
  offline = true;
  await act(() => router.push('/repo/northwind/storefront-web/tags'));
  // Two quiet retries first.
  await pass(10_000);
  expect(screen.getByText(/Can't reach Bitbucket/)).toBeTruthy();

  offline = false;
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  await pass(2000);
  expect(screen.queryByText(/Can't reach Bitbucket/)).toBeNull();
  expect(screen.getByText('v1.0.0')).toBeTruthy();
});
