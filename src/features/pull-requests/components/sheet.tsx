import type { ReactNode } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton, space, Text, useColors } from '@/ui';
import { CommentComposer, type CommentComposerProps } from '@/ui/rich';

/** A page sheet over the current screen, for picking or writing something without losing your place. */
export function Sheet({ visible, title, swipeToClose = true, onClose, children }: { visible: boolean; title: string; swipeToClose?: boolean; onClose: () => void; children: ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal={swipeToClose} onRequestClose={onClose}>
      <View style={[styles.sheet, { backgroundColor: colors.background, paddingBottom: insets.bottom }]}>
        <View style={[styles.header, { borderBottomColor: colors.border }]}>
          <Text variant="heading" accessibilityRole="header" numberOfLines={2} style={styles.flex}>
            {title}
          </Text>
          <IconButton icon="close" label="Close" onPress={onClose} />
        </View>
        {visible ? children : null}
      </View>
    </Modal>
  );
}

interface ComposerSheetProps extends Pick<CommentComposerProps, 'initialValue' | 'placeholder' | 'submitTitle' | 'onSubmit' | 'draftKey' | 'suggestion' | 'repo'> {
  visible: boolean;
  title: string;
  /** What is being answered or commented on. */
  context?: string;
  onClose: () => void;
}
export function ComposerSheet({ visible, title, context, onClose, onSubmit, ...composer }: ComposerSheetProps) {
  // A stray swipe would throw away what's been written.
  return (
    <Sheet visible={visible} title={title} swipeToClose={false} onClose={onClose}>
      <KeyboardAwareScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
        {context ? (
          <Text variant="caption" color="textMuted" numberOfLines={6}>
            {context}
          </Text>
        ) : null}
        <CommentComposer
          {...composer}
          autoFocus
          onCancel={onClose}
          onSubmit={async (markdown) => {
            await onSubmit(markdown);
            onClose();
          }}
        />
      </KeyboardAwareScrollView>
    </Sheet>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheet: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.lg, paddingRight: space.xs, minHeight: 56, borderBottomWidth: StyleSheet.hairlineWidth },
  body: { padding: space.lg, gap: space.md },
});
