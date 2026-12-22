import * as WebBrowser from 'expo-web-browser';

import { API_TOKENS_URL } from '@/auth/api-token';
import { useSession } from '@/auth/session-provider';
import { GapList } from '@/features/accounts/api-token-form';
import { gapsFor } from '@/features/accounts/scopes';
import { Button, EmptyState, Screen, showError, Text } from '@/ui';

export default function TokenPermissions() {
  const session = useSession();
  if (session.kind !== 'api-token') return <EmptyState icon="lock" title="No API token" message="This account doesn’t sign in with one." />;
  const gaps = gapsFor(session);
  return (
    <Screen>
      {!session.scopes?.length ? (
        <EmptyState icon="lock" title="Permissions unknown" message="Bitbucket didn’t say what this token may do. If something is refused, create a token with more scopes." />
      ) : gaps.length ? (
        <>
          <Text>
            Your API token doesn’t cover everything BitCup can do. A token’s scopes can’t be changed, so to use these features create a new one and sign
            in with it. It replaces this one.
          </Text>
          <GapList gaps={gaps} title="Not covered" />
          <Button
            kind="secondary"
            icon="external"
            title="Open API tokens page"
            onPress={() => void WebBrowser.openBrowserAsync(API_TOKENS_URL).catch((error: unknown) => showError("Couldn't open the page", error))}
          />
        </>
      ) : (
        <EmptyState icon="approve" title="Full access" message="Your API token covers everything BitCup can do. Your own permissions on each repository still apply." />
      )}
    </Screen>
  );
}
