import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import * as SecureStore from 'expo-secure-store';
import { Storage } from 'expo-sqlite/kv-store';
import * as WebBrowser from 'expo-web-browser';
import { Alert, Appearance, type AlertButton } from 'react-native';

import type { Session } from '@/auth/session';
import { sessionStore } from '@/auth/session-store';
import { appInfo } from '@/lib/app-info';
import { demoSession } from '@/mocks/demo';
import { scopeGroups } from '../scopes';

jest.mock('expo-web-browser', () => ({ openAuthSessionAsync: jest.fn(), openBrowserAsync: jest.fn(async () => ({ type: 'cancel' })) }));
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  CryptoEncoding: { BASE64: 'base64' },
  getRandomBytes: (n: number) => new Uint8Array(n).fill(7),
  digestStringAsync: async () => 'digest=',
}));

const everyScope = scopeGroups.flatMap((g) => g.scopes.map((s) => `${s}:bitbucket`)).join(', ');
const account = (id: string, name: string): Session => ({
  id,
  kind: 'api-token',
  email: `${id}@example.com`,
  token: `token-${id}`,
  user: { type: 'user', uuid: `{${id}}`, display_name: name },
});

interface Reply {
  status: number;
  body?: unknown;
  scopes?: string;
}
/** What the network answers, by URL suffix. Everything else is an empty page. */
let replies: Record<string, (headers: Record<string, string>) => Reply | Promise<Reply>>;
const realFetch = globalThis.fetch;
let alert: jest.SpyInstance<void, Parameters<typeof Alert.alert>>;

beforeEach(async () => {
  delete process.env.EXPO_PUBLIC_OAUTH_BROKER_URL;
  for (const { id } of sessionStore.getState().sessions) await sessionStore.signOut(id);
  replies = { '/user': () => ({ status: 200, body: { type: 'user', uuid: '{ada}', display_name: 'Ada Lovelace' }, scopes: everyScope }) };
  globalThis.fetch = jest.fn(async (url: string, init: { headers: Record<string, string> }) => {
    const match = Object.keys(replies).find((suffix) => url.endsWith(suffix));
    const { status, body = { values: [] }, scopes = null } = match ? await replies[match](init.headers) : { status: 200 };
    return { status, headers: { get: (name: string) => (name === 'x-oauth-scopes' ? scopes : null) }, text: async () => JSON.stringify(body) };
  }) as unknown as typeof fetch;
  alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => {
  globalThis.fetch = realFetch;
  jest.restoreAllMocks();
});

const open = (initialUrl = '/') => renderRouter('./src/app', { initialUrl });
const pressAlert = async (text: string) => {
  const buttons = alert.mock.lastCall![2] as AlertButton[];
  await act(async () => buttons.find((b) => b.text === text)!.onPress?.());
};
const active = () => sessionStore.getState().activeId;
async function submitToken(email = 'ada@example.com', token = 'ATATTsecret') {
  await fireEvent.changeText(await screen.findByLabelText('Atlassian account email'), email);
  await fireEvent.changeText(screen.getByLabelText('API token'), token);
  await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
}

describe('first run', () => {
  test('offers no OAuth button without a broker', async () => {
    await open();
    expect(await screen.findByText('Sign in with an API token')).toBeTruthy();
    expect(screen.getByText('Try the demo')).toBeTruthy();
    expect(screen.queryByText('Sign in with Bitbucket')).toBeNull();
  });

  test('signs in with an API token', async () => {
    await open();
    await fireEvent.press(await screen.findByText('Sign in with an API token'));
    expect((await screen.findByLabelText('API token')).props.secureTextEntry).toBe(true);
    await submitToken();
    await waitFor(() => expect(active()).toBe('ada'));
    await waitFor(() => expect(screen).toHavePathname('/'));
    expect(JSON.parse((await SecureStore.getItemAsync('bitcup.session.ada'))!)).toMatchObject({ kind: 'api-token', token: 'ATATTsecret' });
  });

  test('shows what is wrong next to the field, and saves nothing', async () => {
    replies['/user'] = ({ Authorization }) => ({ status: Authorization.startsWith('Basic') ? 401 : 200 });
    await open('/sign-in-token');
    await submitToken();
    expect(await screen.findByText(/belongs to a different email/)).toBeTruthy();
    expect(active()).toBeNull();
  });

  test('warns about missing scopes, and signs in anyway if asked to', async () => {
    replies['/user'] = () => ({
      status: 200,
      body: { type: 'user', uuid: '{ada}', display_name: 'Ada Lovelace' },
      scopes: everyScope.replace('write:pullrequest:bitbucket, ', ''),
    });
    await open('/sign-in-token');
    await submitToken();
    expect(await screen.findByText(/you can't create, comment on, approve or merge pull requests/)).toBeTruthy();
    expect(screen.getByText('write:pullrequest:bitbucket')).toBeTruthy();
    expect(active()).toBeNull();
    await fireEvent.press(screen.getByText('Continue anyway'));
    await waitFor(() => expect(active()).toBe('ada'));
  });

  test('signs in with OAuth when a broker is configured', async () => {
    process.env.EXPO_PUBLIC_OAUTH_BROKER_URL = 'https://broker.test';
    replies['/token'] = () => ({ status: 200, body: { access_token: 'access', refresh_token: 'refresh', expires_in: 7200 } });
    const page = jest.mocked(WebBrowser.openAuthSessionAsync);
    page.mockResolvedValueOnce({ type: 'cancel' } as never);
    await open();
    await fireEvent.press(await screen.findByText('Sign in with Bitbucket'));
    expect(alert).not.toHaveBeenCalled();
    expect(active()).toBeNull();

    page.mockImplementationOnce(async (url) => ({ type: 'success', url: `bitcup://oauth?code=grant&state=${new URL(url).searchParams.get('state')}` }));
    await fireEvent.press(await screen.findByText('Sign in with Bitbucket'));
    await waitFor(() => expect(sessionStore.getState().sessions).toMatchObject([{ id: 'ada', kind: 'oauth', refreshToken: 'refresh' }]));
  });
});

describe('settings', () => {
  test('signing out asks first, then removes that account and nothing else', async () => {
    await sessionStore.signIn(account('bob', 'Bob'));
    await sessionStore.signIn(account('ada', 'Ada Lovelace'));
    Storage.setItemSync('workspace.ada', 'one');
    Storage.setItemSync('workspace.bob', 'two');
    await open('/settings');
    await fireEvent.press(await screen.findByRole('button', { name: 'Sign out' }));
    expect(alert.mock.lastCall![1]).toContain('removes your API token');
    await pressAlert('Cancel');
    expect(active()).toBe('ada');

    await fireEvent.press(screen.getByRole('button', { name: 'Sign out' }));
    await pressAlert('Sign out');
    await waitFor(() => expect(active()).toBe('bob'));
    expect(await SecureStore.getItemAsync('bitcup.session.ada')).toBeNull();
    expect(await SecureStore.getItemAsync('bitcup.sessions')).not.toContain('ada');
    expect(Storage.getItemSync('workspace.ada')).toBeNull();
    expect(await SecureStore.getItemAsync('bitcup.session.bob')).toContain('token-bob');
    expect(Storage.getItemSync('workspace.bob')).toBe('two');
  });

  test('switches account', async () => {
    await sessionStore.signIn(account('bob', 'Bob'));
    await sessionStore.signIn(account('ada', 'Ada Lovelace'));
    await open('/settings');
    await fireEvent.press(await screen.findByLabelText(/^Bob, /));
    await waitFor(() => expect(active()).toBe('bob'));
  });

  test('remembers the appearance', async () => {
    const set = jest.spyOn(Appearance, 'setColorScheme').mockImplementation(() => {});
    await sessionStore.signIn(demoSession());
    await open('/settings');
    await fireEvent.press(await screen.findByRole('radio', { name: 'Dark' }));
    expect(set).toHaveBeenLastCalledWith('dark');
    expect(Storage.getItemSync('appearance')).toBe('dark');
    await fireEvent.press(screen.getByRole('radio', { name: 'System' }));
    expect(set).toHaveBeenLastCalledWith('auto');
  });

  test('links to the privacy policy and support only once they exist', async () => {
    await sessionStore.signIn(demoSession());
    jest.replaceProperty(appInfo, 'privacyPolicyUrl', '');
    jest.replaceProperty(appInfo, 'supportUrl', 'https://support.test');
    await open('/settings');
    expect(await screen.findByText('Support')).toBeTruthy();
    expect(screen.queryByText('Privacy policy')).toBeNull();
    await fireEvent.press(screen.getByText('Support'));
    expect(WebBrowser.openBrowserAsync).toHaveBeenLastCalledWith('https://support.test');
  });
});

describe('an expired sign-in', () => {
  test('asks to sign in again, keeps other accounts, and recovers', async () => {
    await sessionStore.signIn(account('bob', 'Bob'));
    await sessionStore.signIn(account('ada', 'Ada Lovelace'));
    let working = false;
    const answer = () => (working ? { status: 200, body: { type: 'user', uuid: '{ada}', display_name: 'Ada Lovelace', values: [] }, scopes: everyScope } : { status: 401 });
    globalThis.fetch = jest.fn(async () => {
      const { status, body = {}, scopes = null } = answer() as Reply;
      return { status, headers: { get: () => scopes }, text: async () => JSON.stringify(body) };
    }) as unknown as typeof fetch;

    await open('/repositories');
    await waitFor(() => expect(alert).toHaveBeenCalledWith('Sign in again', expect.stringContaining('Ada Lovelace'), expect.anything()));
    expect(sessionStore.getState()).toMatchObject({ activeId: 'ada', expiredIds: ['ada'], sessions: [{ id: 'bob' }, { id: 'ada' }] });

    await pressAlert('Sign in');
    expect((await screen.findByLabelText('Atlassian account email')).props.value).toBe('ada@example.com');
    working = true;
    await submitToken('ada@example.com', 'ATATTnew');
    await waitFor(() => expect(sessionStore.getState().expiredIds).toEqual([]));
    expect(sessionStore.getState().sessions).toMatchObject([{ id: 'bob' }, { id: 'ada', token: 'ATATTnew' }]);
  });

  test("one endpoint refusing a working token doesn't end the session", async () => {
    await sessionStore.signIn(account('ada', 'Ada Lovelace'));
    let checked = false;
    globalThis.fetch = jest.fn(async (url: string) => {
      const isUser = url.endsWith('/user');
      checked ||= isUser;
      return { status: isUser ? 200 : 401, headers: { get: () => null }, text: async () => '{}' };
    }) as unknown as typeof fetch;
    await open('/repositories');
    await waitFor(() => expect(checked).toBe(true));
    await act(async () => {});
    expect(sessionStore.getState().expiredIds).toEqual([]);
    expect(alert).not.toHaveBeenCalled();
  });
});
