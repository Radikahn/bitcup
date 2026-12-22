import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
// Sets up mocks that the app's modules need when they load.
import 'expo-router/testing-library';
import { Alert } from 'react-native';

import { sessionStore } from '@/auth/session-store';
import { confirmSignOut } from '@/features/accounts/sign-out';
import { demoSession } from '@/mocks/demo';
import { renderApp } from '@/test-utils';

jest.setTimeout(30_000);
jest.useFakeTimers();
const page = '/repo/northwind/storefront-web/pull-requests/6';
const composer = () => screen.findByLabelText('Write a comment', {}, { timeout: 5000 });

/** Changing account shows Home, so the page is opened again. */
async function as(id: string) {
  await act(() => sessionStore.switchTo(id));
  await act(async () => router.push(page));
  return composer();
}

test("one account never sees another's unsent comment, and signing out forgets only its own", async () => {
  const other = { ...demoSession(), id: 'other' };
  await sessionStore.signIn(other);
  await renderApp(page);
  await fireEvent.changeText(await composer(), 'From the first account');

  expect(await as('other')).toHaveProp('value', '');
  await fireEvent.changeText(await composer(), 'From the second');
  expect(await as('demo')).toHaveProp('value', 'From the first account');

  jest.spyOn(Alert, 'alert').mockImplementationOnce((_title, _message, buttons) => buttons?.at(-1)?.onPress?.());
  await act(() => confirmSignOut(other));
  await waitFor(() => expect(sessionStore.getState().sessions).toHaveLength(1));
  expect(await as('demo')).toHaveProp('value', 'From the first account');
  await act(() => sessionStore.signIn(other));
  expect(await as('other')).toHaveProp('value', '');
});
