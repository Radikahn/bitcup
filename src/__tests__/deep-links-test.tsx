import { fireEvent, waitFor } from '@testing-library/react-native';
import { getConfig } from 'expo/config';
import Constants from 'expo-constants';
import { screen } from 'expo-router/testing-library';

import { redirectSystemPath } from '@/app/+native-intent';
import { renderApp } from '@/test-utils';

const open = (path: string) => redirectSystemPath({ path, initial: true });

test('a link that repeats a parameter opens with the first one', async () => {
  const link = '/repo/northwind/storefront-web/source?path=src&p%61th=docs&ref=main';
  expect(open(link)).toBe('/repo/northwind/storefront-web/source?path=src&ref=main');
  await renderApp(link); // the router asks redirectSystemPath too
  expect((await screen.findAllByText('src')).length).toBeGreaterThan(0);
});

test('other links are left as they are', () => {
  for (const link of ['bitcup://repo/a/b', 'bitcup://repo/a/b/file?path=a%2Fb%20c&ref=x#L3', 'bitcup://repo/a/b?path=%']) expect(open(link)).toBe(link);
});

test('the token screen says so when the account has no token', async () => {
  await renderApp('/settings/token');
  expect(await screen.findByText('No API token')).toBeTruthy();
});

// Outside development it throws, because there is no `window.location`.
test("Expo Router's own list of screens can't be opened", async () => {
  // Jest's constants leave out what config plugins add.
  Constants.expoConfig!.extra = getConfig(process.cwd()).exp.extra;
  await renderApp('/_sitemap');
  await fireEvent.press(await screen.findByText('Go to Home'));
  await waitFor(() => expect(screen).toHavePathname('/'));
});
