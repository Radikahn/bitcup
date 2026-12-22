import { Storage } from 'expo-sqlite/kv-store';
import { Image } from 'expo-image';

import type { Session } from '@/auth/session';
import { sessionStore } from '@/auth/session-store';
import { confirm, showError } from '@/ui';
import { clearDrafts } from '@/ui/rich';

const WHAT_IS_REMOVED: Record<Session['kind'], string> = {
  demo: 'This closes the sample data. You can open it again at any time.',
  'api-token':
    'This removes your API token and this account’s data from this device. The token itself keeps working until it expires or you revoke it in your Atlassian account.',
  oauth:
    'This removes your sign-in and this account’s data from this device. To withdraw BitCup’s access as well, remove it in your Bitbucket settings.',
};

/** Asks first. Other accounts stay signed in. */
export async function confirmSignOut(session: Session) {
  const demo = session.kind === 'demo';
  const agreed = await confirm({
    title: demo ? 'Leave the demo?' : `Sign out ${session.user.display_name}?`,
    message: WHAT_IS_REMOVED[session.kind],
    action: demo ? 'Leave' : 'Sign out',
    destructive: true,
  });
  if (!agreed) return;
  try {
    await sessionStore.signOut(session.id);
  } catch (error) {
    showError("Couldn't sign out", error);
    return;
  }
  // Preferences saved per account, such as the chosen workspace, use keys ending in the session id.
  for (const key of Storage.getAllKeysSync()) if (key.endsWith(`.${session.id}`)) Storage.removeItemSync(key);
  clearDrafts(session.id);
  // Pictures are cached for all accounts together; the others' load again.
  void Image.clearMemoryCache();
  void Image.clearDiskCache();
}
