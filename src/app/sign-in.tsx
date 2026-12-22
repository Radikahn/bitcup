import { router } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { isOAuthAvailable } from '@/auth/oauth';
import { completeSignIn } from '@/features/accounts/complete-sign-in';
import { OAuthButton } from '@/features/accounts/oauth-button';
import { appInfo } from '@/lib/app-info';
import { demoSession } from '@/mocks/demo';
import { Button, Icon, radius, space, Text, useColors } from '@/ui';

export default function SignIn() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={{ backgroundColor: colors.background }}
      alwaysBounceVertical={false}
      contentContainerStyle={[styles.content, { paddingTop: insets.top + space.xxl, paddingBottom: insets.bottom + space.lg }]}>
      <View style={styles.column}>
        <View style={styles.intro}>
          <View style={[styles.mark, { backgroundColor: colors.accent }]}>
            <Icon name="pullRequest" size={34} color="onAccent" />
          </View>
          {/* Already large; growing further would break the name across lines. */}
          <Text variant="title" accessibilityRole="header" maxFontSizeMultiplier={1.8} style={styles.name}>
            {appInfo.name}
          </Text>
          <Text color="textMuted" style={styles.centered}>
            {appInfo.tagline}
          </Text>
        </View>

        <View style={styles.actions}>
          <OAuthButton fresh={false} />
          <Button
            kind={isOAuthAvailable() ? 'secondary' : 'primary'}
            icon="key"
            title="Sign in with an API token"
            onPress={() => router.push('/sign-in-token')}
          />
          <View style={styles.demo}>
            <Button kind="plain" title="Try the demo" onPress={() => void completeSignIn(demoSession())} />
            <Text variant="caption" color="textMuted" style={styles.centered}>
              Made-up repositories and pull requests to explore. No account needed, and nothing leaves this device.
            </Text>
          </View>
        </View>

        <View style={styles.legal}>
          <Text variant="caption" color="textMuted" style={styles.centered}>
            {appInfo.independence}
          </Text>
          {appInfo.privacyPolicyUrl ? (
            <Button kind="plain" title="Privacy policy" onPress={() => void WebBrowser.openBrowserAsync(appInfo.privacyPolicyUrl)} />
          ) : null}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, paddingHorizontal: space.xl },
  column: { flexGrow: 1, width: '100%', maxWidth: 420, alignSelf: 'center', justifyContent: 'center', gap: space.xxl },
  intro: { alignItems: 'center', gap: space.md, flexGrow: 1, justifyContent: 'center' },
  mark: { width: 72, height: 72, borderRadius: radius.lg, borderCurve: 'continuous', alignItems: 'center', justifyContent: 'center' },
  name: { fontSize: 32, lineHeight: 40, textAlign: 'center' },
  centered: { textAlign: 'center' },
  actions: { gap: space.md },
  demo: { gap: space.xs },
  legal: { alignItems: 'center' },
});
