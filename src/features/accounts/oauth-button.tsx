import { useState } from 'react';

import { isOAuthAvailable, signInWithOAuth } from '@/auth/oauth';
import { Button, showError } from '@/ui';
import { completeSignIn } from './complete-sign-in';

/** Renders nothing in builds without an OAuth broker. `fresh`: see signInWithOAuth. */
export function OAuthButton({ fresh, onSignedIn }: { fresh: boolean; onSignedIn?: () => void }) {
  const [busy, setBusy] = useState(false);
  if (!isOAuthAvailable()) return null;
  const signIn = async () => {
    setBusy(true);
    try {
      const session = await signInWithOAuth({ fresh });
      if (session && (await completeSignIn(session))) onSignedIn?.();
    } catch (error) {
      showError("Couldn't sign in", error);
    }
    setBusy(false);
  };
  return <Button title="Sign in with Bitbucket" icon="external" loading={busy} onPress={() => void signIn()} accessibilityHint="Opens Bitbucket’s sign-in page" />;
}
