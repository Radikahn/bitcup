import * as SecureStore from 'expo-secure-store';

import type { Session, SessionState } from './session';

const INDEX_KEY = 'bitcup.sessions';
const sessionKey = (id: string) => `bitcup.session.${id}`;
const OPTIONS: SecureStore.SecureStoreOptions = {
  // Never synced to iCloud or restored onto another device.
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/**
 * Keychain-backed list of accounts. One keychain item per session keeps each value small.
 * React reads it through `subscribe`/`getState`; see SessionProvider.
 */
class SessionStore {
  private state: SessionState = { ready: false, sessions: [], activeId: null };
  private listeners = new Set<() => void>();

  getState = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };

  async load(): Promise<void> {
    let sessions: Session[] = [];
    let activeId: string | null = null;
    try {
      const index = JSON.parse((await SecureStore.getItemAsync(INDEX_KEY, OPTIONS)) ?? 'null') as
        | { ids: string[]; activeId: string | null }
        | null;
      const stored = await Promise.all((index?.ids ?? []).map((id) => SecureStore.getItemAsync(sessionKey(id), OPTIONS)));
      sessions = stored.filter((s) => s !== null).map((s) => JSON.parse(s) as Session);
      activeId = sessions.some((s) => s.id === index?.activeId) ? index!.activeId : (sessions[0]?.id ?? null);
    } catch {
      // Unreadable keychain (e.g. restored backup): start signed out.
    }
    this.set({ ready: true, sessions, activeId });
  }

  /** Adds or replaces an account and makes it active. */
  async signIn(session: Session): Promise<void> {
    await SecureStore.setItemAsync(sessionKey(session.id), JSON.stringify(session), OPTIONS);
    const sessions = [...this.state.sessions.filter((s) => s.id !== session.id), session];
    await this.saveIndex(sessions, session.id);
    this.set({ ready: true, sessions, activeId: session.id });
  }

  /** Persists renewed credentials without changing which account is active. */
  async update(session: Session): Promise<void> {
    if (!this.state.sessions.some((s) => s.id === session.id)) return; // signed out meanwhile
    await SecureStore.setItemAsync(sessionKey(session.id), JSON.stringify(session), OPTIONS);
    this.set({ ...this.state, sessions: this.state.sessions.map((s) => (s.id === session.id ? session : s)) });
  }

  async switchTo(id: string): Promise<void> {
    if (!this.state.sessions.some((s) => s.id === id)) return;
    await this.saveIndex(this.state.sessions, id);
    this.set({ ...this.state, activeId: id });
  }

  async signOut(id: string): Promise<void> {
    await SecureStore.deleteItemAsync(sessionKey(id), OPTIONS);
    const sessions = this.state.sessions.filter((s) => s.id !== id);
    const activeId = this.state.activeId === id ? (sessions[0]?.id ?? null) : this.state.activeId;
    await this.saveIndex(sessions, activeId);
    this.set({ ready: true, sessions, activeId });
  }

  private saveIndex(sessions: Session[], activeId: string | null) {
    return SecureStore.setItemAsync(INDEX_KEY, JSON.stringify({ ids: sessions.map((s) => s.id), activeId }), OPTIONS);
  }
  private set(state: SessionState) {
    this.state = state;
    this.listeners.forEach((l) => l());
  }
}

export const sessionStore = new SessionStore();
