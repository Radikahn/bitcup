import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { IconButton, Row, space, useColors, type IconName } from '@/ui';

/**
 * A row with its own delete button. The button sits beside the row, not inside it: VoiceOver
 * treats a row as one element, so anything nested in it can't be reached.
 */
export function ActionRow({ title, subtitle, icon = 'delete', label, onPress }: { title: string; subtitle?: ReactNode; icon?: IconName; label: string; onPress: () => void }) {
  const colors = useColors();
  return (
    <View style={[styles.line, { backgroundColor: colors.surface }]}>
      <View style={styles.row}>
        <Row title={title} subtitle={subtitle} />
      </View>
      <IconButton icon={icon} color="danger" label={label} onPress={onPress} />
    </View>
  );
}

const styles = StyleSheet.create({
  line: { flexDirection: 'row', alignItems: 'center', paddingRight: space.sm },
  row: { flex: 1 },
});
