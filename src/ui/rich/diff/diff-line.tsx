import { useRef } from 'react';
import { Pressable, StyleSheet, Text as RNText, View } from 'react-native';

import { space, useColors, type ThemeColors } from '../../theme';
import { CodeText, useSegments } from '../code/code-text';
import { MAX_ROW } from '../code/lines';
import { MONO, type CodeMetrics } from '../code/metrics';
import { copyText } from '../code/selection';
import { Slide, type Sideways } from '../code/sideways';
import { displayText, grammarFor, languageForPath, LineHighlighter } from '../highlight';
import type { DiffFile, DiffHunk, DiffLine } from './parse';
import { changedRanges } from './words';

export interface LineLook {
  metrics: CodeMetrics;
  wrap: boolean;
  sideways: Sideways;
  /** Two columns of numbers, or only the one that matters on narrow screens. */
  bothNumbers: boolean;
}

interface DiffLineProps {
  file: DiffFile;
  hunk: DiffHunk;
  index: number;
  look: LineLook;
  gutter: number;
  selected: boolean;
  selecting: boolean;
  onPress?: () => void;
  onLongPress: () => void;
  onTouch?: () => void;
  /** In side by side, the column this line is in. */
  side?: 'old' | 'new';
}

const SPOKEN = { add: 'Added', remove: 'Removed', context: '' };
const MARK = { add: '+', remove: '−', context: ' ' };

export function lineColors(kind: DiffLine['kind'], colors: ThemeColors) {
  if (kind === 'add') return { background: colors.diffAdd, strong: colors.diffAddStrong };
  if (kind === 'remove') return { background: colors.diffRemove, strong: colors.diffRemoveStrong };
  return { background: colors.surface, strong: undefined };
}

export function DiffLineRow({ file, hunk, index, look, gutter, selected, selecting, onPress, onLongPress, onTouch, side }: DiffLineProps) {
  const colors = useColors();
  const { metrics, wrap, sideways, bothNumbers } = look;
  const line = hunk.lines[index];
  const { background, strong } = lineColors(line.kind, colors);
  const shown = displayText(line.text.slice(0, MAX_ROW));
  const segments = useSegments(highlighterFor(file, hunk), index, shown, changedRanges(hunk, index));
  const hidden = line.text.length - MAX_ROW;
  const remark = [hidden > 0 && ` … ${hidden.toLocaleString()} more characters`, line.kind !== 'context' && mixedEndings(hunk) && line.cr && ' ␍', line.noNewline && '  no newline at end of file']
    .filter(Boolean)
    .join('');
  const content = <CodeText segments={remark ? [...segments, { text: remark, kind: 'comment' }] : segments} metrics={metrics} wrap={wrap} strongColor={strong} />;

  const number = (value: number | undefined) => (
    <RNText
      allowFontScaling={false}
      style={[styles.number, { width: gutter, color: colors.textMuted, fontFamily: MONO, fontSize: metrics.numberSize, lineHeight: metrics.lineHeight }]}>
      {value ?? ''}
    </RNText>
  );
  const pressedAt = useRef<number>(undefined);
  const spokenNumber = line.kind === 'remove' ? line.from : line.to;
  return (
    <Pressable
      onPressIn={(e) => {
        pressedAt.current = e.nativeEvent.pageX;
      }}
      // Rows are as wide as the screen, so a sideways swipe ends on the row it began on. It isn't a tap.
      // VoiceOver activates without a touch, so there is no start to compare with.
      onPress={
        onPress &&
        ((e) => {
          const swiped = pressedAt.current !== undefined && Math.abs(e.nativeEvent.pageX - pressedAt.current) >= 10;
          pressedAt.current = undefined;
          if (!swiped) onPress();
        })
      }
      onLongPress={onLongPress}
      onTouchStart={onTouch}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={`${SPOKEN[line.kind]} ${spokenNumber ?? ''}: ${shown.trim() || 'blank'}${line.noNewline ? ', no newline at end of file' : ''}`.trim()}
      accessibilityState={selecting ? { selected } : undefined}
      accessibilityHint={onPress && !selecting ? 'Adds a comment' : undefined}
      accessibilityActions={[{ name: 'copy', label: 'Copy line' }]}
      onAccessibilityAction={() => void copyText(line.text)}
      style={({ pressed }) => [styles.line, { backgroundColor: selected || (pressed && onPress) ? colors.accentSoft : background }]}>
      {side ? (
        number(side === 'old' ? line.from : line.to)
      ) : bothNumbers ? (
        <>
          {number(line.from)}
          {number(line.to)}
        </>
      ) : (
        number(spokenNumber)
      )}
      <RNText
        allowFontScaling={false}
        style={{
          width: Math.ceil(metrics.advance * 1.5),
          color: line.kind === 'add' ? colors.success : colors.danger,
          fontFamily: MONO,
          fontSize: metrics.fontSize,
          lineHeight: metrics.lineHeight,
        }}>
        {MARK[line.kind]}
      </RNText>
      {wrap ? (
        <View style={styles.fill}>{content}</View>
      ) : (
        <Slide offsets={sideways.offsets} file={file.path}>
          {content}
        </Slide>
      )}
    </Pressable>
  );
}

const highlighters = new WeakMap<DiffHunk, LineHighlighter>();
/** Each hunk is coloured on its own, since what comes before it is unknown. */
function highlighterFor(file: DiffFile, hunk: DiffHunk): LineHighlighter {
  let highlighter = highlighters.get(hunk);
  if (!highlighter) highlighters.set(hunk, (highlighter = new LineHighlighter(grammarFor(languageForPath(file.path)), hunk.lines)));
  return highlighter;
}

const endings = new WeakMap<DiffHunk, boolean>();
/** Marks line endings only where a change touches them. */
function mixedEndings(hunk: DiffHunk): boolean {
  let mixed = endings.get(hunk);
  if (mixed === undefined) {
    const changed = hunk.lines.filter((l) => l.kind !== 'context');
    endings.set(hunk, (mixed = changed.some((l) => l.cr) && changed.some((l) => !l.cr)));
  }
  return mixed;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  line: { flex: 1, flexDirection: 'row', paddingRight: space.xs },
  number: { textAlign: 'right', paddingRight: 6 },
});
