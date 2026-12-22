import { Storage } from 'expo-sqlite/kv-store';
import * as SecureStore from 'expo-secure-store';

import type { OAuthSession, OAuthTokens, Session, SessionState } from './session';

const INDEX_KEY = 'bitcup.sessions';
const sessionKey = (id: string) => `bitcup.session.${id}`;
/** Lives in the app's own storage, which iOS deletes with the app. The keychain outlives it. */
const INSTALLED_KEY = 'installed';
const OPTIONS: SecureStore.SecureStoreOptions = {
  // Never synced to iCloud or restored onto another device.
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

interface Index {
  ids: string[];
  activeId: string | null;
}

/**
 * Keychain-backed list of accounts. One keychain item per session keeps each value small.
 * React reads it through `subscribe`/`getState`; see SessionProvider.
 */
class SessionStore {
  private state: SessionState = { ready: false, sessions: [], activeId: null, expiredIds: [] };
  private listeners = new Set<() => void>();
  private queue: Promise<unknown> = Promise.resolve();
  /** Accounts the keychain wouldn't hand over at launch. Dropping them from the index would strand their tokens. */
  private unread: string[] = [];

  getState = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  load(): Promise<void> {
    return this.exclusive(async () => {
      let sessions: Session[] = [];
      let activeId: string | null = null;
      try {
        const index = JSON.parse((await SecureStore.getItemAsync(INDEX_KEY, OPTIONS)) ?? 'null') as Index | null;
        if (!Storage.getItemSync(INSTALLED_KEY)) {
          // Reinstalled: deleting the app should have signed these accounts out.
          for (const id of index?.ids ?? []) await SecureStore.deleteItemAsync(sessionKey(id), OPTIONS);
          await SecureStore.deleteItemAsync(INDEX_KEY, OPTIONS);
          Storage.setItemSync(INSTALLED_KEY, '1');
        } else {
          this.unread = [];
          const read = await Promise.all((index?.ids ?? []).map((id) => readSession(id).catch(() => void this.unread.push(id))));
          sessions = read.filter((s) => !!s);
          activeId = sessions.some((s) => s.id === index?.activeId) ? index!.activeId : (sessions[0]?.id ?? null);
        }
      } catch {
        // Unreadable keychain (e.g. restored backup): start signed out.
      }
      this.set({ ready: true, sessions, activeId, expiredIds: [] });
    });
  }

  /** Adds or replaces an account and makes it active. */
  signIn(session: Session): Promise<void> {
    return this.exclusive(async () => {
      await writeSession(session);
      const exists = this.state.sessions.some((s) => s.id === session.id);
      const sessions = exists ? this.state.sessions.map((s) => (s.id === session.id ? session : s)) : [...this.state.sessions, session];
      await this.writeIndex(sessions, session.id);
      Storage.setItemSync(INSTALLED_KEY, '1');
      this.set({ ready: true, sessions, activeId: session.id, expiredIds: this.state.expiredIds.filter((id) => id !== session.id) });
    });
  }

  /**
   * Fails if the keychain can't be written, such as while the device is locked. Checked before spending
   * a refresh token, because its replacement would be lost if it couldn't be saved.
   */
  assertWritable(session: OAuthSession): Promise<void> {
    return this.exclusive(async () => {
      if (this.holds(session)) await writeSession(session);
    });
  }

  /** Swaps in renewed tokens, unless the account signed out or in again while they were being fetched. */
  replaceTokens(previous: OAuthSession, tokens: OAuthTokens): Promise<void> {
    return this.exclusive(async () => {
      if (!this.holds(previous)) return;
      const renewed: OAuthSession = { ...previous, ...tokens };
      // The old token is spent, so the new one is used even in the unlikely case that saving it fails:
      // the session then lasts until the app closes instead of ending now.
      await writeSession(renewed).catch(() => {});
      this.set({ ...this.state, sessions: this.state.sessions.map((s) => (s.id === renewed.id ? renewed : s)) });
    });
  }

  markExpired(id: string) {
    const known = this.state.sessions.some((s) => s.id === id);
    if (known && !this.state.expiredIds.includes(id)) this.set({ ...this.state, expiredIds: [...this.state.expiredIds, id] });
  }

  switchTo(id: string): Promise<void> {
    return this.exclusive(async () => {
      if (!this.state.sessions.some((s) => s.id === id)) return;
      await this.writeIndex(this.state.sessions, id);
      this.set({ ...this.state, activeId: id });
    });
  }

  signOut(id: string): Promise<void> {
    return this.exclusive(async () => {
      await SecureStore.deleteItemAsync(sessionKey(id), OPTIONS);
      const sessions = this.state.sessions.filter((s) => s.id !== id);
      const activeId = this.state.activeId === id ? (sessions[0]?.id ?? null) : this.state.activeId;
      await this.writeIndex(sessions, activeId);
      this.set({ ready: true, sessions, activeId, expiredIds: this.state.expiredIds.filter((e) => e !== id) });
    });
  }

  private writeIndex(sessions: Session[], activeId: string | null) {
    const ids = sessions.map((s) => s.id);
    const index: Index = { ids: [...ids, ...this.unread.filter((id) => !ids.includes(id))], activeId };
    return SecureStore.setItemAsync(INDEX_KEY, JSON.stringify(index), OPTIONS);
  }
  private holds(session: OAuthSession) {
    return this.state.sessions.some((s) => s.id === session.id && s.kind === 'oauth' && s.refreshToken === session.refreshToken);
  }
  /** One change at a time, so a token being saved can't resurrect an account that is signing out. */
  private exclusive<T>(change: () => Promise<T>): Promise<T> {
    const result = this.queue.then(change);
    this.queue = result.catch(() => {});
    return result;
  }
  private set(state: SessionState) {
    this.state = state;
    this.listeners.forEach((l) => l());
  }
}

const writeSession = (session: Session) => SecureStore.setItemAsync(sessionKey(session.id), JSON.stringify(session), OPTIONS);

/** One damaged item shouldn't sign every account out. It can't be used again, so it is removed. */
async function readSession(id: string): Promise<Session | null> {
  const item = await SecureStore.getItemAsync(sessionKey(id), OPTIONS);
  try {
    return JSON.parse(item ?? 'null') as Session | null;
  } catch {
    await SecureStore.deleteItemAsync(sessionKey(id), OPTIONS);
    return null;
  }
}

export const sessionStore = new SessionStore();
