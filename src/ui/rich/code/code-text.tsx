import { useSyncExternalStore } from 'react';
import { StyleSheet, Text as RNText, View } from 'react-native';

import { useColors } from '../../theme';
import { toSegments, useSyntaxColors, type LineHighlighter, type Segment } from '../highlight';
import { MONO, type CodeMetrics } from './metrics';

/** One native text can't be much wider than 16,000 pixels, so unwrapped lines are laid out in pieces. */
const PIECE = 500;

interface CodeTextProps {
  segments: Segment[];
  metrics: CodeMetrics;
  wrap: boolean;
  /** Background of word-level changes. */
  strongColor?: string;
}
/** One line of source. Native text nodes are the main cost of a code list, so it uses as few as it can. */
export function CodeText({ segments, metrics, wrap, strongColor }: CodeTextProps) {
  const colors = useColors();
  const syntax = useSyntaxColors();
  const style = { color: colors.text, fontFamily: MONO, fontSize: metrics.fontSize, lineHeight: metrics.lineHeight };
  const render = (runs: Segment[], key?: number) => (
    <RNText key={key} allowFontScaling={false} numberOfLines={wrap ? undefined : 1} ellipsizeMode="clip" style={style}>
      {runs.length === 0
        ? ' '
        : runs.map((s, i) =>
            s.kind || s.strong ? (
              <RNText key={i} style={{ color: s.kind ? syntax[s.kind] : colors.text, backgroundColor: s.strong ? strongColor : undefined }}>
                {s.text}
              </RNText>
            ) : (
              s.text
            ),
          )}
    </RNText>
  );
  if (wrap || segments.reduce((sum, s) => sum + s.text.length, 0) <= PIECE) return render(segments);
  return <View style={styles.row}>{splitSegments(segments, PIECE).map(render)}</View>;
}

export function splitSegments(segments: Segment[], size: number): Segment[][] {
  const pieces: Segment[][] = [[]];
  let room = size;
  for (const segment of segments) {
    for (let pos = 0; pos < segment.text.length; ) {
      if (room === 0) {
        pieces.push([]);
        room = size;
      }
      const text = segment.text.slice(pos, pos + room);
      pieces[pieces.length - 1].push({ ...segment, text });
      pos += text.length;
      room -= text.length;
    }
  }
  return pieces;
}

/** Coloured runs for one line, corrected later if the highlighter had to guess its context. */
export function useSegments(highlighter: LineHighlighter, index: number, text: string, changed?: [number, number][]): Segment[] {
  const state = useSyncExternalStore(
    (notify) => highlighter.subscribe(index, notify),
    () => highlighter.stateAt(index),
  );
  return toSegments(text, highlighter.tokens(text, state), changed);
}

const styles = StyleSheet.create({ row: { flexDirection: 'row' } });
