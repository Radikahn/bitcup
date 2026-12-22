import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { ApiError, errorMessage } from '@/api/errors';
import { Button } from './controls';
import { Icon, type IconName } from './icon';
import { Text } from './text';
import { space, useColors } from './theme';

export function Loading({ label = 'Loading' }: { label?: string }) {
  const colors = useColors();
  return (
    <View style={styles.center} accessible accessibilityLabel={label} accessibilityState={{ busy: true }}>
      <ActivityIndicator color={colors.textMuted} />
    </View>
  );
}

export function EmptyState({ title, message, icon, action }: { title: string; message?: string; icon?: IconName; action?: { title: string; onPress: () => void } }) {
  return (
    <View style={styles.center}>
      {icon ? <Icon name={icon} size={36} /> : null}
      <Text variant="heading" style={styles.text}>
        {title}
      </Text>
      {message ? (
        <Text color="textMuted" style={styles.text}>
          {message}
        </Text>
      ) : null}
      {action ? <Button kind="secondary" {...action} /> : null}
    </View>
  );
}

/** Replaces content that failed to load. */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const scopes = error instanceof ApiError ? error.requiredScopes : [];
  return (
    <View style={styles.center}>
      <Icon name="error" size={32} color="danger" />
      <Text style={styles.text}>{errorMessage(error)}</Text>
      {scopes.length ? (
        <Text variant="caption" color="textMuted" style={styles.text}>
          Your sign-in is missing: {scopes.join(', ')}
        </Text>
      ) : null}
      {onRetry ? <Button kind="secondary" title="Try again" icon="refresh" onPress={onRetry} /> : null}
    </View>
  );
}

/** For failures next to content that is still useful. */
export function InlineError({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <View style={styles.inline}>
      <Text variant="caption" color="danger" style={styles.flex}>
        {errorMessage(error)}
      </Text>
      {onRetry ? <Button kind="plain" title="Try again" onPress={onRetry} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center', gap: space.md, padding: space.xxl },
  inline: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.lg },
  text: { textAlign: 'center' },
});
