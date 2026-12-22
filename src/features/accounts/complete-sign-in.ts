import type { Session } from '@/auth/session';
import { sessionStore } from '@/auth/session-store';
import { hapticSuccess, showError } from '@/ui';

/** Saves the account and makes it active. The router then moves on by itself; see app/_layout.tsx. */
export async function completeSignIn(session: Session): Promise<boolean> {
  try {
    await sessionStore.signIn(session);
    hapticSuccess();
    return true;
  } catch {
    showError("Couldn't save your sign-in", new Error('This device’s keychain isn’t available. Unlock the device and try again.'));
    return false;
  }
}
