import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useEffect, useMemo, useRef } from 'react';
import { Pressable, StyleSheet, Text as RNText, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fileSize, plural } from '@/lib/format';
import { IconButton } from '../controls';
import { EmptyState } from '../states';
import { Text } from '../text';
import { space, useColors } from '../theme';
import { CodeText, useSegments } from './code/code-text';
import { toRows, widest, type CodeRow } from './code/lines';
import { MONO, useCodeMetrics, type CodeMetrics } from './code/metrics';
import { useWrapLines } from './code/preferences';
import { scrollToRow } from './code/scroll-to-row';
import { copyText, SelectionBar, useLineSelection } from './code/selection';
import { Slide, useSideways, type Sideways } from './code/sideways';
import { WrapButton } from './code/toolbar';
import { displayText, grammarFor, languageForPath, languageLabel, LineHighlighter } from './highlight';

export interface CodeViewProps {
  code: string;
  /** Used to choose the syntax highlighter. */
  path: string;
  /** 1-based line to scroll to and highlight, e.g. from code search. */
  highlightLine?: number;
}
/** Source code with line numbers. Fills its parent and scrolls itself. */
export function CodeView({ code, path, highlightLine }: CodeViewProps) {
  const colors = useColors();
  const metrics = useCodeMetrics();
  const insets = useSafeAreaInsets();
  const window = useWindowDimensions();
  const width = window.width - insets.left - insets.right;
  const [wrap] = useWrapLines();
  // Explicitly memoised: the highlighter makes progress in the background and must keep its identity.
  const { lines, rows, language, highlighter } = useMemo(() => {
    const source = toRows(code);
    const name = source.highlight ? languageForPath(path) : undefined;
    return { ...source, language: name, highlighter: new LineHighlighter(grammarFor(name), source.lines) };
  }, [code, path]);
  const { selection, begin, extend, clear } = useLineSelection();
  const sideways = useSideways(!wrap);
  const list = useRef<FlashListRef<CodeRow>>(null);

  const target = highlightLine ? rows.findIndex((row) => row.line === highlightLine - 1) : -1;
  useEffect(() => {
    if (target < 0) return;
    // After the first layout: the list can't aim at a row before it knows its own height.
    let stop: (() => void) | undefined;
    const timer = setTimeout(() => {
      if (list.current) stop = scrollToRow(list.current, { index: target, viewPosition: 0.3 });
    }, 50);
    return () => {
      clearTimeout(timer);
      stop?.();
    };
  }, [target, code]);

  const gutter = metrics.gutter(lines.length);
  const touch = () => sideways.touch(FILE, widest(lines) * metrics.advance + gutter + space.lg - width);

  if (!code) return <EmptyState title="Empty file" icon="file" />;
  return (
    <View style={[styles.fill, { backgroundColor: colors.surface, paddingLeft: insets.left, paddingRight: insets.right }]}>
      {sideways.wrap(
        <FlashList
          ref={list}
          data={rows}
          contentInsetAdjustmentBehavior="automatic"
          keyExtractor={(row) => `${row.line}.${row.part?.[0] ?? 0}`}
          extraData={{ selection, wrap, metrics, highlighter, highlightLine, width }}
          ListHeaderComponent={
            <View style={styles.toolbar}>
              <Text variant="caption" color="textMuted" style={window.fontScale > 1.5 ? styles.summaryAlone : styles.fill}>
                {[plural(lines.length, 'line'), fileSize(new TextEncoder().encode(code).length), language && languageLabel(language)].filter(Boolean).join(' · ')}
              </Text>
              <WrapButton />
              <IconButton icon="copy" label="Copy file" onPress={() => void copyText(code)} />
            </View>
          }
          ListFooterComponent={<View style={{ height: selection ? 160 : space.xl }} />}
          renderItem={({ item, index }) => (
            <Line
              row={item}
              text={lines[item.line].text}
              highlighter={highlighter}
              metrics={metrics}
              gutter={gutter}
              wrap={wrap}
              sideways={sideways}
              onTouch={wrap ? undefined : touch}
              target={item.line + 1 === highlightLine}
              selected={!!selection && index >= selection.first && index <= selection.last}
              selecting={!!selection}
              onLongPress={() => begin(index)}
              onPress={() => extend(index)}
            />
          )}
        />,
      )}
      {selection ? (
        <SelectionBar
          count={rows[selection.last].line - rows[selection.first].line + 1}
          getText={() =>
            lines
              .slice(rows[selection.first].line, rows[selection.last].line + 1)
              .map((l) => l.text)
              .join('\n')
          }
          onDone={clear}
        />
      ) : null}
    </View>
  );
}

/** Everything here is one file, so all lines share one sideways offset. */
const FILE = 'file';

interface LineProps {
  row: CodeRow;
  text: string;
  highlighter: LineHighlighter;
  metrics: CodeMetrics;
  gutter: number;
  wrap: boolean;
  sideways: Sideways;
  onTouch?: () => void;
  target: boolean;
  selected: boolean;
  selecting: boolean;
  onPress: () => void;
  onLongPress: () => void;
}
function Line({ row, text, highlighter, metrics, gutter, wrap, sideways, onTouch, target, selected, selecting, onPress, onLongPress }: LineProps) {
  const colors = useColors();
  const shown = displayText(row.part ? text.slice(...row.part) : text);
  const segments = useSegments(highlighter, row.line, shown);
  const content = <CodeText segments={segments} metrics={metrics} wrap={wrap} />;
  const number = row.part && row.part[0] > 0 ? '' : String(row.line + 1);
  return (
    <Pressable
      onPress={selecting ? onPress : undefined}
      onLongPress={onLongPress}
      onTouchStart={onTouch}
      accessibilityLabel={`${row.line + 1}: ${shown.trim() || 'blank'}`}
      accessibilityState={selecting ? { selected } : undefined}
      accessibilityActions={[{ name: 'copy', label: 'Copy line' }]}
      onAccessibilityAction={() => void copyText(text)}
      style={[styles.line, { backgroundColor: selected ? colors.accentSoft : target ? colors.warningSoft : undefined }]}>
      <RNText
        allowFontScaling={false}
        style={[styles.number, { width: gutter, color: colors.textMuted, fontFamily: MONO, fontSize: metrics.numberSize, lineHeight: metrics.lineHeight }]}>
        {number}
      </RNText>
      {wrap ? (
        <View style={styles.fill}>{content}</View>
      ) : (
        <Slide offsets={sideways.offsets} file={FILE}>
          {content}
        </Slide>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', paddingLeft: space.lg, paddingRight: space.xs },
  // At the accessibility text sizes, sharing a line with the buttons breaks words in two.
  summaryAlone: { width: '100%' },
  line: { flexDirection: 'row', paddingRight: space.sm },
  number: { textAlign: 'right', paddingRight: space.sm },
});
