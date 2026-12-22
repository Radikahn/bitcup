import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { sessionStore } from '@/auth/session-store';
import { renderApp } from '@/test-utils';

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
