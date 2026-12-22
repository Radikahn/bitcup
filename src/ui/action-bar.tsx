import { ActivityIndicator, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, ButtonRow } from './controls';
import { Glass } from './glass';
import { Icon, type IconName } from './icon';
import { Text } from './text';
import { MAX_CONTENT_WIDTH, radius, space, useColors } from './theme';

export interface Action {
  icon: IconName;
  title: string;
  onPress: () => void;
  /** The one action most people came for. */
  primary?: boolean;
  loading?: boolean;
  accessibilityHint?: string;
}

const HEIGHT = 64;
/** Space a page leaves at its end so the bar never covers its last lines. */
export const ACTION_BAR_SPACE = HEIGHT + space.xl;

/**
 * Whether actions float over the page. At the accessibility text sizes three labels don't fit side by
 * side, so the page shows <ActionButtons> among its content instead.
 */
export const useActionsFloat = () => useWindowDimensions().fontScale <= 1.5;

/** What you can do with this screen, always in reach of a thumb. Pass it to Screen as `floating`. */
export function ActionBar({ actions }: { actions: Action[] }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={[styles.place, { bottom: Math.max(insets.bottom, space.md) }]}>
      <Glass style={styles.bar}>
        {actions.map(({ icon, title, onPress, primary, loading, accessibilityHint }) => {
          const color = primary ? 'onAccent' : 'text';
          return (
            <Pressable
              key={icon}
              accessibilityRole="button"
              accessibilityLabel={title}
              accessibilityHint={accessibilityHint}
              accessibilityState={{ disabled: !!loading, busy: !!loading }}
              disabled={loading}
              onPress={onPress}
              style={({ pressed }) => [styles.action, primary && { backgroundColor: colors.accentFill }, pressed && styles.pressed]}>
              {loading ? <ActivityIndicator color={colors[color]} style={styles.symbol} /> : <Icon name={icon} color={color} size={20} />}
              <Text variant="caption" color={color} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={styles.label}>
                {title}
              </Text>
            </Pressable>
          );
        })}
      </Glass>
    </View>
  );
}

/** The same actions as ordinary buttons. */
export function ActionButtons({ actions }: { actions: Action[] }) {
  return (
    <ButtonRow>
      {actions.map(({ primary, ...action }) => (
        <Button key={action.icon} kind={primary ? 'primary' : 'secondary'} {...action} />
      ))}
    </ButtonRow>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', left: space.xl, right: space.xl, alignItems: 'center' },
  bar: { flexDirection: 'row', gap: space.xs, width: '100%', maxWidth: MAX_CONTENT_WIDTH / 1.5, padding: 5, borderRadius: radius.full },
  action: { flex: 1, minHeight: HEIGHT - 10, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: space.sm, borderRadius: radius.full },
  symbol: { height: 20 },
  label: { fontWeight: '600' },
  pressed: { opacity: 0.6 },
});
