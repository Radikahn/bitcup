import type { ReactNode } from 'react';
import { Modal, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Button, Screen, space, Text, useColors } from '@/ui';

/** A short form over the list it edits. */
export function FormSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const colors = useColors();
  // Beside the button, the title breaks mid-word at the accessibility text sizes.
  const stacked = useWindowDimensions().fontScale > 1.5;
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.sheet, { backgroundColor: colors.background }]}>
        <View style={[styles.header, stacked && styles.headerStacked]}>
          <Text variant="heading" accessibilityRole="header" style={!stacked && styles.flex}>
            {title}
          </Text>
          <Button kind="plain" title="Close" onPress={onClose} />
        </View>
        <Screen>{children}</Screen>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheet: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingTop: space.md },
  headerStacked: { flexDirection: 'column', alignItems: 'flex-start' },
});
