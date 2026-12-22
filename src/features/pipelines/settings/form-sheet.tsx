import type { ReactNode } from 'react';
import { Modal, StyleSheet, View } from 'react-native';

import { Button, Screen, space, Text, useColors } from '@/ui';

/** A short form over the list it edits. */
export function FormSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const colors = useColors();
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.sheet, { backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <Text variant="heading" accessibilityRole="header" style={styles.flex}>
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
});
