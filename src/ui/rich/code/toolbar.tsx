import { Pressable, StyleSheet } from 'react-native';

import { Text } from '../../text';
import { space } from '../../theme';
import { useSideBySide, useWrapLines } from './preferences';

/** Names what tapping does, since an icon for "wrap lines" is anyone's guess. */
function Toggle({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: on }} accessibilityLabel={label} onPress={onPress} style={styles.toggle}>
      <Text variant="caption" color={on ? 'accent' : 'textMuted'} style={styles.label}>
        {label}
      </Text>
    </Pressable>
  );
}

export function WrapButton() {
  const [on, toggle] = useWrapLines();
  return <Toggle on={on} label="Wrap" onPress={toggle} />;
}
export function SideBySideButton() {
  const [on, toggle] = useSideBySide();
  return <Toggle on={on} label="Side by side" onPress={toggle} />;
}

const styles = StyleSheet.create({
  toggle: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.sm },
  label: { fontWeight: '600' },
});
