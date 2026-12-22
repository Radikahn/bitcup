import { router } from 'expo-router';
import { useEffect, useSyncExternalStore } from 'react';
import { Alert } from 'react-native';

import { links } from '@/lib/links';
import { sessionStore } from './session-store';

/**
 * Asks to sign in again when the active account's credentials stop working, or when switching to an
 * account in that state. "Not now" keeps the account, marked in Settings, and leaves the others alone.
 */
export function ExpiredSessionPrompt() {
  const { sessions, activeId, expiredIds } = useSyncExternalStore(sessionStore.subscribe, sessionStore.getState);
  const expired = activeId !== null && expiredIds.includes(activeId);
  const name = sessions.find((s) => s.id === activeId)?.user.display_name;
  useEffect(() => {
    if (!expired || !activeId) return;
    Alert.alert('Sign in again', `Bitbucket no longer accepts the sign-in for ${name}. It may have expired or been revoked.`, [
      { text: 'Not now', style: 'cancel' },
      { text: 'Sign in', onPress: () => router.push(links.addAccount(activeId)) },
    ]);
  }, [expired, activeId, name]);
  return null;
}
