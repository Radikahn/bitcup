import { StyleSheet, View } from 'react-native';

import type { Session } from '@/auth/session';
import { sessionStore } from '@/auth/session-store';
import { useSession, useSessionState } from '@/auth/session-provider';
import { useAppearance, type AppearanceChoice } from '@/features/accounts/appearance';
import { legalRows } from '@/features/accounts/legal-rows';
import { gapsFor, worthWarning } from '@/features/accounts/scopes';
import { confirmSignOut } from '@/features/accounts/sign-out';
import { links } from '@/lib/links';
import { Avatar, Button, ChipPicker, Icon, Pill, radius, Row, Screen, Section, showError, space, Text, useColors } from '@/ui';

const describe = (session: Session) =>
  session.kind === 'demo' ? 'Demo with sample data' : session.kind === 'oauth' ? 'Signed in with Bitbucket' : session.email;

const APPEARANCES: { value: AppearanceChoice; label: string }[] = [
  { value: 'auto', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export default function Settings() {
  const session = useSession();
  const { sessions, expiredIds } = useSessionState();
  const { choice, choose } = useAppearance();
  const colors = useColors();
  const expired = expiredIds.includes(session.id);
  const limits = worthWarning(gapsFor(session)).length;

  return (
    <Screen>
      <View style={styles.header}>
        <Avatar account={session.user} size={60} />
        <View style={styles.headerText}>
          <Text variant="title">{session.user.display_name}</Text>
          <Text color="textMuted">{describe(session)}</Text>
        </View>
      </View>

      {expired ? (
        <Section footer="Bitbucket no longer accepts this account’s sign-in.">
          <Row leading="error" title="Sign in again" href={links.addAccount(session.id)} />
        </Section>
      ) : null}

      <Section title="Accounts">
        {(sessions.length > 1 ? sessions : []).map((s) => {
          const active = s.id === session.id;
          const needsSignIn = expiredIds.includes(s.id);
          return (
            <Row
              key={s.id}
              leading={<Avatar account={s.user} size={32} />}
              title={s.user.display_name}
              subtitle={describe(s)}
              trailing={needsSignIn ? <Pill label="Signed out" tone="warning" /> : active ? <Icon name="check" color="accent" /> : undefined}
              accessibilityLabel={`${s.user.display_name}, ${describe(s)}${needsSignIn ? ', needs signing in again' : ''}${active ? ', current account' : ''}`}
              onPress={() => void sessionStore.switchTo(s.id).catch((error: unknown) => showError("Couldn't switch account", error))}
            />
          );
        })}
        <Row leading="add" title="Add account" href={links.addAccount()} />
      </Section>

      <Section title="Security">
        <Row leading="key" title="SSH and GPG keys" href={links.accountKeys()} />
        {session.kind === 'api-token' ? (
          <Row leading="lock" title="Token permissions" subtitle={limits ? 'Some features are limited' : undefined} href="/settings/token" />
        ) : null}
      </Section>

      <Section title="Appearance">
        <View style={styles.appearance}>
          <ChipPicker label="Appearance" options={APPEARANCES} value={choice} onChange={choose} />
        </View>
        <Row leading="palette" title="Accent colour" trailing={<View style={[styles.swatch, { backgroundColor: colors.accentFill }]} />} href="/settings/accent" />
      </Section>

      <Section>
        <Row leading="file" title="About BitCup" href="/settings/about" />
        {legalRows()}
      </Section>

      <Button kind="danger" title={session.kind === 'demo' ? 'Leave the demo' : 'Sign out'} onPress={() => void confirmSignOut(session)} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  headerText: { flex: 1, gap: 2 },
  appearance: { padding: space.lg },
  swatch: { width: 28, height: 28, borderRadius: radius.full },
});
