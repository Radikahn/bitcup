import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { isOAuthAvailable } from '@/auth/oauth';
import { useSessionState } from '@/auth/session-provider';
import { ApiTokenForm } from '@/features/accounts/api-token-form';
import { completeSignIn } from '@/features/accounts/complete-sign-in';
import { OAuthButton } from '@/features/accounts/oauth-button';
import { demoSession } from '@/mocks/demo';
import { Button, Screen, space, Text } from '@/ui';

/** Adds another account, or renews the one whose id is in `renew`. */
export default function AddAccount() {
  const { renew } = useLocalSearchParams<{ renew?: string }>();
  const { sessions } = useSessionState();
  const renewing = sessions.find((s) => s.id === renew);
  const done = () => router.dismissTo('/');
  return (
    <Screen>
      <Stack.Screen options={{ title: renewing ? 'Sign in again' : 'Add account' }} />
      {renewing ? (
        <Text>
          Sign in as <Text style={styles.name}>{renewing.user.display_name}</Text> to keep using this account. Your other accounts aren’t affected.
        </Text>
      ) : null}
      {isOAuthAvailable() ? (
        <View style={styles.oauth}>
          {/* Another account is already signed in, probably in the browser too. */}
          <OAuthButton fresh onSignedIn={done} />
          <Text variant="heading" accessibilityRole="header" style={styles.or}>
            Or use an API token
          </Text>
        </View>
      ) : null}
      <ApiTokenForm initialEmail={renewing?.kind === 'api-token' ? renewing.email : undefined} onSignedIn={done} />
      {!renewing && !sessions.some((s) => s.kind === 'demo') ? (
        <Button kind="plain" title="Add the demo account" onPress={() => void completeSignIn(demoSession()).then((ok) => ok && done())} />
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  name: { fontWeight: '600' },
  oauth: { gap: space.xl },
  or: { marginBottom: -space.sm },
});
