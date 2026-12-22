import * as Clipboard from 'expo-clipboard';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Pressable, StyleSheet, useColorScheme, useWindowDimensions, View } from 'react-native';
import { KeyboardController } from 'react-native-keyboard-controller';

import { errorMessage } from '@/api/errors';
import { API_TOKENS_URL, SignInError, verifyApiToken } from '@/auth/api-token';
import type { Session } from '@/auth/session';
import { Avatar, Button, Icon, radius, Section, showError, space, Text, TextField, useColors } from '@/ui';
import { completeSignIn } from './complete-sign-in';
import { gapsFor, scopeGroups, worthWarning, type ScopeGap } from './scopes';

interface Props {
  initialEmail?: string;
  onSignedIn?: () => void;
}

/** How to make a token, then the form. A token that can't do much is accepted, after saying so. */
export function ApiTokenForm({ initialEmail = '', onSignedIn }: Props) {
  const colors = useColors();
  const dark = useColorScheme() === 'dark';
  // iOS blanks its paste control when the label doesn't fit, so the frame grows with the text.
  const scale = Math.max(1, useWindowDimensions().fontScale);
  const [email, setEmail] = useState(initialEmail);
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ message: string; field?: 'email' | 'token' }>();
  const [limited, setLimited] = useState<Session>();

  const save = async (session: Session) => {
    setBusy(true);
    if (await completeSignIn(session)) onSignedIn?.();
    setBusy(false);
  };
  const submit = async () => {
    KeyboardController.dismiss();
    setProblem(undefined);
    setBusy(true);
    try {
      const session = await verifyApiToken(email, token);
      if (worthWarning(gapsFor(session)).length) setLimited(session);
      else await save(session);
    } catch (error) {
      setProblem({ message: errorMessage(error), field: error instanceof SignInError ? error.field : undefined });
    }
    setBusy(false);
  };

  if (limited) {
    return (
      <LimitedToken
        session={limited}
        gaps={worthWarning(gapsFor(limited))}
        busy={busy}
        onContinue={() => void save(limited)}
        onBack={() => {
          setLimited(undefined);
          setToken('');
        }}
      />
    );
  }

  return (
    <>
      <View style={styles.block}>
        <Step number={1}>
          <Text>Open the API tokens page of your Atlassian account.</Text>
          <Button
            kind="secondary"
            icon="external"
            title="Open API tokens page"
            onPress={() => void WebBrowser.openBrowserAsync(API_TOKENS_URL).catch((error: unknown) => showError("Couldn't open the page", error))}
          />
        </Step>
        <Step number={2}>
          <Text>
            Choose <Text style={styles.strong}>Create API token with scopes</Text>, give it a name and an expiry date, and pick{' '}
            <Text style={styles.strong}>Bitbucket</Text> as the app.
          </Text>
        </Step>
        <Step number={3}>
          <Text>Select the scopes for what you want to do.</Text>
          <ScopeList />
        </Step>
        <Step number={4}>
          <Text>Create the token, copy it and paste it below. Atlassian shows it only once.</Text>
        </Step>
      </View>

      <View style={styles.block}>
        <TextField
          label="Atlassian account email"
          value={email}
          onChangeText={setEmail}
          error={problem?.field === 'email' ? problem.message : undefined}
          placeholder="you@example.com"
          keyboardType="email-address"
          textContentType="username"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => KeyboardController.setFocusTo('next')}
          editable={!busy}
        />
        <TextField
          label="API token"
          value={token}
          onChangeText={setToken}
          error={problem?.field === 'token' ? problem.message : undefined}
          hint="Kept in this device’s keychain and sent only to Bitbucket."
          secureTextEntry
          textContentType="password"
          autoComplete="current-password"
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          returnKeyType="go"
          onSubmitEditing={() => void submit()}
          editable={!busy}
        />
        {/* The system's paste control: iOS doesn't ask for permission when it's used. */}
        {Clipboard.isPasteButtonAvailable ? (
          <Clipboard.ClipboardPasteButton
            key={`${dark} ${scale}`}
            acceptedContentTypes={['plain-text']}
            displayMode="iconAndLabel"
            cornerStyle="medium"
            backgroundColor={colors.surfaceRaised}
            foregroundColor={colors.text}
            style={[styles.paste, { height: 44 * scale, width: 120 * scale }]}
            onPress={(data) => {
              if (data.type === 'text' && !busy) setToken(data.text.trim());
            }}
          />
        ) : null}
        {problem && !problem.field ? (
          <Text color="danger" accessibilityRole="alert" accessibilityLiveRegion="polite">
            {problem.message}
          </Text>
        ) : null}
        <Button title="Sign in" loading={busy} disabled={!email.trim() || !token.trim()} onPress={() => void submit()} />
      </View>
    </>
  );
}

function Step({ number, children }: { number: number; children: React.ReactNode }) {
  return (
    <View style={styles.step}>
      <Text color="accent" style={styles.number}>
        {number}
      </Text>
      <View style={styles.stepBody}>{children}</View>
    </View>
  );
}

const LEVELS: { level: (typeof scopeGroups)[number]['level']; title: string }[] = [
  { level: 'basic', title: 'To sign in and look around' },
  { level: 'everyday', title: 'To review, edit and run things' },
  { level: 'admin', title: 'To manage repositories, access and keys' },
];

function ScopeList() {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  return (
    <View style={[styles.scopes, { borderColor: colors.border, backgroundColor: colors.surface }]}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.scopesToggle}>
        <Text variant="label" color="accent" style={styles.flex}>
          {open ? 'Hide scopes' : 'Show scopes and what they’re for'}
        </Text>
        <View style={{ transform: [{ rotate: open ? '-90deg' : '90deg' }] }}>
          <Icon name="chevron" size={13} color="accent" />
        </View>
      </Pressable>
      {open
        ? LEVELS.map(({ level, title }) => (
            <View key={level} style={styles.level}>
              <Text variant="label" accessibilityRole="header">
                {title}
              </Text>
              {scopeGroups
                .filter((group) => group.level === level)
                .map((group) => (
                  <View key={group.feature} accessible style={styles.scope}>
                    <Text variant="caption">{group.feature}</Text>
                    {group.scopes.map((scope) => (
                      <Text key={scope} variant="mono" color="textMuted">
                        {scope}:bitbucket
                      </Text>
                    ))}
                  </View>
                ))}
            </View>
          ))
        : null}
    </View>
  );
}

function LimitedToken({ session, gaps, busy, onContinue, onBack }: { session: Session; gaps: ScopeGap[]; busy: boolean; onContinue: () => void; onBack: () => void }) {
  return (
    <>
      <View style={styles.person}>
        <Avatar account={session.user} size={48} />
        <View style={styles.flex}>
          <Text variant="heading">{session.user.display_name}</Text>
          <Text color="textMuted">The token works, but some features will be limited.</Text>
        </View>
      </View>
      <GapList gaps={gaps} title="Not covered by this token" />
      <View style={styles.block}>
        <Button title="Continue anyway" loading={busy} onPress={onContinue} />
        <Button kind="secondary" title="Use a different token" disabled={busy} onPress={onBack} />
      </View>
    </>
  );
}

export function GapList({ gaps, title }: { gaps: ScopeGap[]; title?: string }) {
  return (
    <Section title={title}>
      {gaps.map((gap) => (
        <View key={gap.feature} accessible style={styles.gap}>
          <Text variant="label">{gap.feature}</Text>
          <Text variant="caption" color="textMuted">
            Without this, {gap.without}.
          </Text>
          <Text variant="mono" color="textMuted">
            {gap.missing.map((scope) => `${scope}:bitbucket`).join('\n')}
          </Text>
        </View>
      ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  block: { gap: space.lg },
  strong: { fontWeight: '600' },
  step: { flexDirection: 'row', gap: space.md },
  number: { fontWeight: '700', minWidth: 18, fontVariant: ['tabular-nums'] },
  stepBody: { flex: 1, gap: space.md },
  scopes: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, borderCurve: 'continuous' },
  scopesToggle: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, paddingHorizontal: space.md, paddingVertical: space.sm },
  level: { gap: space.md, padding: space.md, paddingTop: space.sm },
  scope: { gap: 2 },
  paste: { maxWidth: '100%', marginTop: -space.sm },
  person: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  gap: { gap: space.xs, paddingHorizontal: space.lg, paddingVertical: space.md },
});
