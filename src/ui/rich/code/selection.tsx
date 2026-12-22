import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Modal, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { plural } from '@/lib/format';
import { Button, hapticSuccess, IconButton } from '../../controls';
import { Text } from '../../text';
import { space, useColors } from '../../theme';
import { MONO, useCodeMetrics } from './metrics';

/** Enough for any sensible excerpt; native text views slow down well before a megabyte. */
const MAX_EDITABLE = 200_000;

export interface LineSelection {
  first: number;
  last: number;
}
/**
 * Selecting code by whole lines. Native text selection can't cross the rows of a virtualised list,
 * so a long press picks a line, taps extend it, and "Select text" opens the lines in one native
 * text view for picking out words.
 */
export function useLineSelection() {
  const [anchor, setAnchor] = useState<{ start: number; end: number }>();
  return {
    selection: anchor && { first: Math.min(anchor.start, anchor.end), last: Math.max(anchor.start, anchor.end) },
    begin: (row: number) => {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      setAnchor({ start: row, end: row });
    },
    extend: (row: number) => setAnchor((a) => ({ start: a?.start ?? row, end: row })),
    clear: () => setAnchor(undefined),
  };
}

export async function copyText(text: string) {
  await Clipboard.setStringAsync(text);
  hapticSuccess();
}

/** Bar shown over the bottom of the list while lines are selected. */
export function SelectionBar({ count, getText, onDone }: { count: number; getText: () => string; onDone: () => void }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState<string>();
  return (
    <View style={[styles.bar, { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, space.sm) }]}>
      <View style={styles.summary}>
        <Text variant="label" accessibilityLiveRegion="polite" style={styles.fill}>
          {plural(count, 'line')} selected
        </Text>
        <IconButton icon="close" label="Cancel selection" color="textMuted" onPress={onDone} />
      </View>
      <View style={styles.actions}>
        <Button title="Copy" icon="copy" onPress={() => void copyText(getText()).then(onDone)} />
        <Button title="Select text" kind="secondary" onPress={() => setText(getText())} />
      </View>
      <TextSheet text={text} onClose={() => setText(undefined)} />
    </View>
  );
}

function TextSheet({ text, onClose }: { text: string | undefined; onClose: () => void }) {
  const colors = useColors();
  const metrics = useCodeMetrics();
  return (
    <Modal visible={text !== undefined} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.fill, { backgroundColor: colors.surface }]}>
        <View style={styles.sheetHeader}>
          <Text variant="heading" accessibilityRole="header" style={styles.fill}>
            Select text
          </Text>
          <Button title="Done" kind="plain" onPress={onClose} />
        </View>
        <TextInput
          accessibilityLabel="Selected code"
          editable={false}
          multiline
          scrollEnabled
          allowFontScaling={false}
          value={text?.slice(0, MAX_EDITABLE)}
          style={[styles.fill, styles.sheetText, { color: colors.text, fontFamily: MONO, fontSize: metrics.fontSize, lineHeight: metrics.lineHeight }]}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, borderTopWidth: StyleSheet.hairlineWidth, paddingHorizontal: space.lg, paddingTop: space.xs, gap: space.sm },
  summary: { flexDirection: 'row', alignItems: 'center' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.lg, paddingTop: space.sm },
  sheetText: { paddingHorizontal: space.lg, textAlignVertical: 'top' },
});
