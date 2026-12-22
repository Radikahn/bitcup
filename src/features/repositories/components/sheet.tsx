import type { ReactNode } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IconButton, space, Text, useColors } from '@/ui';

/** A modal page for short tasks: picking a ref, filling a small form. */
export function Sheet({ visible, title, onClose, children }: { visible: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const colors = useColors();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView edges={['top', 'bottom']} style={[styles.fill, { backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <Text variant="heading" accessibilityRole="header" style={styles.fill}>
            {title}
          </Text>
          <IconButton icon="close" label="Close" onPress={onClose} />
        </View>
        {visible ? children : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.lg, paddingRight: space.xs, paddingTop: space.xs },
});
