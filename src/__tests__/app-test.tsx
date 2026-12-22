import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { useColorScheme } from 'react-native';

import { sessionStore } from '@/auth/session-store';
import { renderApp } from '@/test-utils';

afterEach(() => void jest.mocked(useColorScheme).mockReturnValue('light'));

test('signing in to the demo opens the app, and signing out leaves it', async () => {
  await renderRouter('./src/app', { initialUrl: '/' });
  await fireEvent.press(await screen.findByText('Try the demo'));
  await waitFor(() => expect(screen).toHavePathname('/'));
  await act(() => sessionStore.signOut('demo'));
  await waitFor(() => expect(screen).toHavePathname('/sign-in'));
});

test('the demo account can browse repositories', async () => {
  await renderApp('/repositories');
  // Home, in the tab behind, lists it too.
  expect((await screen.findAllByText('storefront-web')).length).toBeGreaterThan(0);
});

test.each([
  ['dark', 'light'],
  ['light', 'dark'],
] as const)('in the %s appearance the clock is %s', async (scheme, clock) => {
  // Native screens would otherwise colour it for the phone's appearance, not the app's.
  jest.mocked(useColorScheme).mockReturnValue(scheme);
  await renderApp('/');
  await screen.findByText('Waiting for your review');
  const styles = screen.container.queryAll((node) => node.props.statusBarStyle !== undefined).map((node) => node.props.statusBarStyle);
  expect(new Set(styles)).toEqual(new Set([clock]));
});
