import type { ReactNode } from 'react';
import { Modal, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { IconButton } from './controls';
import { Text } from './text';
import { space, useColors } from './theme';

interface SheetProps {
  visible?: boolean;
  title: string;
  /** Turn off where a stray swipe would throw away what someone wrote. */
  swipeToClose?: boolean;
  onClose: () => void;
  children: ReactNode;
}
/** A page over the current screen, for picking or writing something without losing your place. */
export function Sheet({ visible = true, title, swipeToClose = true, onClose, children }: SheetProps) {
  const colors = useColors();
  const large = useWindowDimensions().fontScale > 1.5;
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal={swipeToClose} onRequestClose={onClose}>
      {/* Android and landscape phones show it full screen, up to the status bar. */}
      <SafeAreaView edges={['top', 'left', 'right']} style={[styles.sheet, { backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <Text variant="title" accessibilityRole="header" numberOfLines={large ? undefined : 2} style={styles.title}>
            {title}
          </Text>
          <IconButton glass icon="close" label="Close" color="text" onPress={onClose} />
        </View>
        {visible ? children : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1 },
  title: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.xs },
});
