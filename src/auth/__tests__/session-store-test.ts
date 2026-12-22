import { Storage } from 'expo-sqlite/kv-store';
import * as SecureStore from 'expo-secure-store';

import { identify, type Session } from '../session';
import { sessionStore } from '../session-store';

const account = (id: string): Session => ({
  id,
  kind: 'api-token',
  email: `${id}@example.com`,
  token: `token-${id}`,
  user: { type: 'user', uuid: `{${id}}`, display_name: id },
});
const ids = () => sessionStore.getState().sessions.map((s) => s.id);

beforeEach(async () => {
  for (const id of ids()) await sessionStore.signOut(id);
});

test('accounts are remembered, and signing out of one leaves the others', async () => {
  await sessionStore.signIn(account('one'));
  await sessionStore.signIn(account('two'));
  await sessionStore.switchTo('one');
  await sessionStore.load();
  expect(ids()).toEqual(['one', 'two']);
  expect(sessionStore.getState().activeId).toBe('one');
  await sessionStore.signOut('one');
  expect(sessionStore.getState()).toMatchObject({ activeId: 'two', sessions: [account('two')] });
  expect(await SecureStore.getItemAsync('bitcup.session.one')).toBeNull();
});

test('signing in again replaces the account, in place, and clears its expiry', async () => {
  await sessionStore.signIn(account('one'));
  await sessionStore.signIn(account('two'));
  sessionStore.markExpired('one');
  sessionStore.markExpired('two');
  await sessionStore.signIn({ ...account('one'), token: 'newer' } as Session);
  expect(ids()).toEqual(['one', 'two']);
  expect(sessionStore.getState().expiredIds).toEqual(['two']);
});

test("a damaged keychain item doesn't take the other accounts with it", async () => {
  await sessionStore.signIn(account('one'));
  await sessionStore.signIn(account('two'));
  await SecureStore.setItemAsync('bitcup.session.two', '{broken');
  await sessionStore.load();
  expect(sessionStore.getState()).toMatchObject({ activeId: 'one' });
  expect(ids()).toEqual(['one']);
});

test('reinstalling the app starts signed out, though iOS keeps the keychain', async () => {
  await sessionStore.signIn(account('one'));
  Storage.removeItemSync('installed');
  await sessionStore.load();
  expect(ids()).toEqual([]);
  expect(await SecureStore.getItemAsync('bitcup.session.one')).toBeNull();
});

test('a session keeps only what the app shows about its user', () => {
  const links = { avatar: { href: 'https://a' }, repositories: { href: 'https://b' } };
  const raw = { type: 'user', uuid: '{ab-1}', display_name: 'Ada', links, has_2fa_enabled: true };
  const { id, user } = identify(raw);
  expect(id).toBe('ab-1');
  expect(user).toEqual({ type: 'user', uuid: '{ab-1}', display_name: 'Ada', links: { avatar: { href: 'https://a' } } });
});
