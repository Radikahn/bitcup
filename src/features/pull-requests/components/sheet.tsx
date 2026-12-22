import { StyleSheet } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { Sheet, space, Text } from '@/ui';
import { CommentComposer, type CommentComposerProps } from '@/ui/rich';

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
      <KeyboardAwareScrollView contentInsetAdjustmentBehavior="automatic" keyboardShouldPersistTaps="handled" contentContainerStyle={styles.body}>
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

const styles = StyleSheet.create({ body: { padding: space.lg, gap: space.md } });
