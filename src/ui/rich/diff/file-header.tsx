import { Pressable, StyleSheet, View } from 'react-native';

import { plural } from '@/lib/format';
import { Pill, type Tone } from '../../controls';
import { Icon } from '../../icon';
import { Text } from '../../text';
import { space, useColors } from '../../theme';
import type { DiffFile, DiffStatus } from './parse';

const STATUS: Record<DiffStatus, { label: string; tone: Tone } | undefined> = {
  added: { label: 'Added', tone: 'success' },
  removed: { label: 'Deleted', tone: 'danger' },
  renamed: { label: 'Renamed', tone: 'info' },
  copied: { label: 'Copied', tone: 'info' },
  modified: undefined,
};

export function Counts({ added, removed }: { added: number; removed: number }) {
  return (
    <View style={styles.counts}>
      {added ? (
        <Text variant="caption" color="success" maxFontSizeMultiplier={2} style={styles.count}>
          +{added.toLocaleString()}
        </Text>
      ) : null}
      {removed ? (
        <Text variant="caption" color="danger" maxFontSizeMultiplier={2} style={styles.count}>
          −{removed.toLocaleString()}
        </Text>
      ) : null}
    </View>
  );
}

/** Stays on screen while its file scrolls by. Tapping folds the file away. */
export function FileHeader({ file, comments, collapsed, onToggle }: { file: DiffFile; comments: number; collapsed: boolean; onToggle: () => void }) {
  const colors = useColors();
  const slash = file.path.lastIndexOf('/');
  const name = file.path.slice(slash + 1);
  const folder = file.path.slice(0, Math.max(slash, 0));
  const status = STATUS[file.status];
  const detail = file.oldPath ? `from ${file.oldPath}` : folder;
  const spoken = [
    name,
    file.oldPath ? `${status?.label ?? 'Moved'} from ${file.oldPath}` : status?.label,
    folder && `in ${folder}`,
    file.added && `${file.added} added`,
    file.removed && `${file.removed} removed`,
    comments && plural(comments, 'comment'),
  ];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken.filter(Boolean).join(', ')}
      accessibilityState={{ expanded: !collapsed }}
      onPress={onToggle}
      style={({ pressed }) => [styles.header, { backgroundColor: pressed ? colors.border : colors.surfaceRaised, borderColor: colors.border }]}>
      <View style={!collapsed && styles.open}>
        <Icon name="chevron" size={13} />
      </View>
      <View style={styles.names}>
        <Text variant="label" numberOfLines={2} maxFontSizeMultiplier={2} style={styles.name}>
          {name}
        </Text>
        {detail ? (
          <Text variant="caption" color="textMuted" numberOfLines={1} ellipsizeMode="head" maxFontSizeMultiplier={2}>
            {detail}
          </Text>
        ) : null}
      </View>
      <View style={styles.facts}>
        {status ? <Pill label={status.label} tone={status.tone} /> : null}
        <Counts added={file.added} removed={file.removed} />
        {comments ? (
          <View style={styles.counts}>
            <Icon name="comment" size={13} />
            <Text variant="caption" color="textMuted" maxFontSizeMultiplier={2} style={styles.count}>
              {comments}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 48,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  open: { transform: [{ rotate: '90deg' }] },
  names: { flex: 1 },
  name: { fontWeight: '600' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', columnGap: space.sm, flexShrink: 1, maxWidth: '50%' },
  counts: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  count: { fontWeight: '600', fontVariant: ['tabular-nums'] },
});
