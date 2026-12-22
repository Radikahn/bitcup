import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Pressable, RefreshControl, StyleSheet, Text as RNText, View, useWindowDimensions } from 'react-native';
import { KeyboardAwareScrollView, type KeyboardAwareScrollViewProps } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Comment } from '@/api/models';
import { plural } from '@/lib/format';
import { IconButton } from '../controls';
import { EmptyState, Loading } from '../states';
import { Text } from '../text';
import { MAX_CONTENT_WIDTH, radius, space, useColors } from '../theme';
import { widest } from './code/lines';
import { MONO, useCodeMetrics } from './code/metrics';
import { useSideBySide, useWrapLines } from './code/preferences';
import { scrollToRow } from './code/scroll-to-row';
import { SelectionBar, useLineSelection } from './code/selection';
import { useSideways } from './code/sideways';
import { SideBySideButton, WrapButton } from './code/toolbar';
import { useTopInset } from './code/top-inset';
import { DiffLineRow, lineColors } from './diff/diff-line';
import { Counts, FileHeader } from './diff/file-header';
import type { DiffFile, DiffHunk, DiffLine } from './diff/parse';
import { buildRows, collapseReason, type DiffRow } from './diff/rows';
import { useParsedDiff } from './diff/use-parsed-diff';
import { displayText } from './highlight';

/** Where an inline comment attaches. Exactly one of `from` (old file) or `to` (new file) is set. */
export interface DiffAnchor {
  path: string;
  from?: number;
  to?: number;
}
export interface DiffViewProps {
  /** Raw unified diff, as returned by the diff endpoints. May contain many files. Until there is one, only the header shows. */
  diff: string | undefined;
  /** Rendered above the files and scrolls with them. */
  header?: ReactElement;
  /** Scroll to this file once loaded. */
  initialPath?: string;
  /** Inline comments to place under their lines. File-level ones go under the file header. */
  comments?: Comment[];
  /** Renders one comment thread: the root and its replies, oldest first. */
  renderThread?: (thread: Comment[]) => ReactNode;
  /** Enables tapping a line to comment on it. */
  onPressLine?: (anchor: DiffAnchor) => void;
  onRefresh?: () => Promise<unknown>;
}

/** Side by side needs room for two readable columns. */
const SIDE_BY_SIDE_WIDTH = 700;

/** A diff of any size. Fills its parent and scrolls itself. */
export function DiffView({ diff, header, initialPath, comments, renderThread, onPressLine, onRefresh }: DiffViewProps) {
  const colors = useColors();
  const metrics = useCodeMetrics();
  const insets = useSafeAreaInsets();
  const width = useWindowDimensions().width - insets.left - insets.right;
  const files = useParsedDiff(diff ?? '');
  const [wrap] = useWrapLines();
  const [prefersSideBySide] = useSideBySide();
  const wide = width >= SIDE_BY_SIDE_WIDTH;
  const sideBySide = wide && prefersSideBySide;
  const [toggled, setToggled] = useState<Record<string, boolean>>({});
  const [refreshing, setRefreshing] = useState(false);
  const { selection, begin, extend, clear } = useLineSelection();
  const sideways = useSideways(!wrap);
  const list = useRef<FlashListRef<DiffRow>>(null);
  const { frame, inset, marker } = useTopInset();

  const isCollapsed = (file: DiffFile) => toggled[file.path] ?? ((files?.length ?? 0) > 1 && file.path !== initialPath && !!collapseReason(file));
  const showThreads = !!renderThread;
  const { rows, stickyIndices } = useMemo(() => {
    const built = files ? buildRows(files, { comments: showThreads ? comments : undefined, isCollapsed, sideBySide }) : [];
    return { rows: built, stickyIndices: built.flatMap((row, i) => (row.type === 'file' ? [i] : [])) };
    // isCollapsed depends only on what is listed here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, comments, showThreads, toggled, initialPath, sideBySide]);

  const setCollapsed = (path: string, collapsed: boolean, stuck: boolean) => {
    clear();
    setToggled((t) => ({ ...t, [path]: collapsed }));
    // Folding a file from its stuck header would otherwise leave the reader somewhere in the next one.
    if (stuck && collapsed) {
      const index = rows.findIndex((r) => r.type === 'file' && r.file.path === path);
      setTimeout(() => void list.current?.scrollToIndex({ index, viewOffset: -(inset ?? 0), animated: false }), 0);
    }
  };

  const ready = !!files && inset !== undefined;
  useEffect(() => {
    if (!ready || !initialPath) return;
    const index = rows.findIndex((r) => r.type === 'file' && (r.file.path === initialPath || r.file.oldPath === initialPath));
    if (index >= 0 && list.current) return scrollToRow(list.current, { index, viewOffset: -inset });
    // Only on arrival: later changes to the rows must not move the reader.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, initialPath]);

  const column = sideBySide ? width / 2 : width;
  const gutterOf = (file: DiffFile) => metrics.gutter(lastLine(file));
  const mark = Math.ceil(metrics.advance * 1.5);

  const renderLine = (row: number, file: DiffFile, hunk: DiffHunk, index: number, side?: 'old' | 'new') => {
    const gutter = gutterOf(file);
    // A second number column is only worth it while plenty of room is left for code.
    const bothNumbers = !side && width - gutter * 2 >= metrics.advance * 44;
    const gutters = (bothNumbers ? 2 : 1) * gutter + mark;
    const line = hunk.lines[index];
    const comment = onPressLine && anchorFor(file, line) ? () => onPressLine(anchorFor(file, line)!) : undefined;
    return (
      <DiffLineRow
        file={file}
        hunk={hunk}
        index={index}
        side={side}
        look={{ metrics, wrap, sideways, bothNumbers }}
        gutter={gutter}
        selecting={!!selection}
        selected={!!selection && row >= selection.first && row <= selection.last}
        onPress={selection ? () => extend(row) : comment}
        onLongPress={() => begin(row)}
        onTouch={wrap ? undefined : () => sideways.touch(file.path, widest(allLines(file)) * metrics.advance + gutters + space.lg - column)}
      />
    );
  };

  const renderRow = (row: DiffRow, index: number, stuck: boolean) => {
    switch (row.type) {
      case 'file': {
        const collapsed = isCollapsed(row.file);
        return <FileHeader file={row.file} comments={row.comments} collapsed={collapsed} onToggle={() => setCollapsed(row.file.path, !collapsed, stuck)} />;
      }
      case 'hunk':
        return (
          <View style={[styles.hunk, { backgroundColor: colors.background }]}>
            <RNText
              allowFontScaling={false}
              numberOfLines={1}
              accessibilityLabel={`Line ${row.hunk.to}${row.hunk.section ? `, ${row.hunk.section}` : ''}`}
              style={{ color: colors.textMuted, fontFamily: MONO, fontSize: metrics.numberSize + 1, lineHeight: metrics.lineHeight + 4 }}>
              {`Line ${row.hunk.to}${row.hunk.section ? `  ${displayText(row.hunk.section)}` : ''}`}
            </RNText>
          </View>
        );
      case 'line':
        return renderLine(index, row.file, row.hunk, row.i);
      case 'pair':
        return (
          <View style={styles.pair}>
            {([['old', row.left], ['new', row.right]] as const).map(([side, i]) => (
              <View key={side} style={[styles.half, { backgroundColor: colors.surfaceRaised }, side === 'new' && { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.border }]}>
                {i === undefined ? null : renderLine(index, row.file, row.hunk, i, side)}
              </View>
            ))}
          </View>
        );
      case 'note': {
        const { expand } = row;
        const body = (
          <View style={[styles.note, { backgroundColor: colors.surface }]}>
            <Text variant="caption" color="textMuted" style={styles.fill}>
              {row.text}
            </Text>
            {expand ? (
              <Text variant="caption" color="accent" style={styles.bold}>
                Show
              </Text>
            ) : null}
          </View>
        );
        return expand ? (
          <Pressable accessibilityRole="button" accessibilityLabel={`${row.text}. Show`} onPress={() => setCollapsed(expand, false, false)}>
            {body}
          </Pressable>
        ) : (
          body
        );
      }
      case 'orphans':
        return (
          <View style={styles.orphans}>
            <Text variant="heading" accessibilityRole="header">
              Comments on other files
            </Text>
            <Text variant="caption" color="textMuted">
              These files are no longer part of this diff.
            </Text>
          </View>
        );
      case 'thread':
        return (
          <View style={[styles.thread, { backgroundColor: colors.background }]}>
            {/* Keyed because list rows are reused, and a reply being written must not jump threads. */}
            <View key={row.key} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              {row.note ? (
                <Text variant="caption" color="textMuted">
                  {row.note}
                </Text>
              ) : null}
              {row.context ? <Snippet lines={row.context} /> : null}
              {renderThread?.(row.thread)}
            </View>
          </View>
        );
    }
  };

  const totals = (files ?? []).reduce((sum, f) => ({ added: sum.added + f.added, removed: sum.removed + f.removed }), { added: 0, removed: 0 });
  const anyOpen = !!files?.some((f) => !isCollapsed(f));
  const selectedLines = selection ? rows.slice(selection.first, selection.last + 1).flatMap(linesOf) : [];

  return (
    <View ref={frame} style={[styles.fill, { backgroundColor: colors.background, paddingLeft: insets.left, paddingRight: insets.right }]}>
      {sideways.wrap(
        <FlashList
          ref={list}
          data={rows}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          renderScrollComponent={Scroller}
          keyExtractor={(row) => row.key}
          getItemType={(row) => row.type}
          stickyHeaderIndices={stickyIndices}
          stickyHeaderConfig={{ offset: inset ?? 0 }}
          // FlashList adds that offset as a gap after the header, but the system has already made room.
          ListHeaderComponentStyle={{ marginBottom: -(inset ?? 0) }}
          extraData={{ selection, wrap, metrics, colors, toggled, renderThread, onPressLine, width }}
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={() => {
                  setRefreshing(true);
                  void onRefresh().finally(() => setRefreshing(false));
                }}
              />
            ) : undefined
          }
          ListHeaderComponent={
            <>
              {marker}
              {/* The code below uses the whole width; what introduces it is read like any screen. */}
              <View style={styles.column}>{header}</View>
              {files?.length ? (
                <View style={styles.toolbar}>
                  <View accessible accessibilityLabel={`${plural(files.length, 'file')}, ${totals.added} added, ${totals.removed} removed`} style={styles.totals}>
                    <Text variant="label">{plural(files.length, 'file')}</Text>
                    <Counts {...totals} />
                  </View>
                  <WrapButton />
                  {wide ? <SideBySideButton /> : null}
                  {files.length > 1 ? (
                    <IconButton
                      icon={anyOpen ? 'collapse' : 'expand'}
                      label={anyOpen ? 'Collapse all files' : 'Expand all files'}
                      onPress={() => {
                        clear();
                        setToggled(Object.fromEntries(files.map((f) => [f.path, anyOpen])));
                      }}
                    />
                  ) : null}
                </View>
              ) : null}
            </>
          }
          ListEmptyComponent={diff === undefined ? null : files ? <EmptyState title="No changes" icon="file" /> : <Loading label="Loading changes" />}
          ListFooterComponent={<View style={{ height: selection ? 160 : space.xxl }} />}
          renderItem={({ item, index, target }) => renderRow(item, index, target === 'StickyHeader')}
        />,
      )}
      {selection ? <SelectionBar count={selectedLines.length} getText={() => selectedLines.map((l) => l.text).join('\n')} onDone={clear} /> : null}
    </View>
  );
}

/** Keeps a reply being written inside a thread above the keyboard, with a few lines to spare. */
function Scroller(props: KeyboardAwareScrollViewProps) {
  return <KeyboardAwareScrollView bottomOffset={80} {...props} />;
}

/** The code a comment was about, for comments whose lines are gone. */
function Snippet({ lines }: { lines: DiffLine[] }) {
  const colors = useColors();
  const metrics = useCodeMetrics();
  return (
    <View style={[styles.snippet, { borderColor: colors.border }]}>
      {lines.map((line, i) => (
        <RNText
          key={i}
          allowFontScaling={false}
          numberOfLines={2}
          style={{ backgroundColor: lineColors(line.kind, colors).background, color: colors.text, fontFamily: MONO, fontSize: metrics.fontSize, lineHeight: metrics.lineHeight, paddingHorizontal: space.sm }}>
          {displayText(line.text) || ' '}
        </RNText>
      ))}
    </View>
  );
}

/** Comments on unchanged lines attach to the new file, as on bitbucket.org. */
function anchorFor(file: DiffFile, line: DiffLine): DiffAnchor | undefined {
  if (line.kind === 'remove') return line.from === undefined ? undefined : { path: file.path, from: line.from };
  return { path: file.path, to: line.to };
}

function linesOf(row: DiffRow): DiffLine[] {
  if (row.type === 'line') return [row.hunk.lines[row.i]];
  if (row.type !== 'pair') return [];
  const i = row.right ?? row.left;
  return i === undefined ? [] : [row.hunk.lines[i]];
}

function lastLine(file: DiffFile): number {
  const hunk = file.hunks.at(-1);
  return hunk ? Math.max(hunk.from, hunk.to) + hunk.lines.length : 0;
}

const joined = new WeakMap<DiffFile, DiffLine[]>();
function allLines(file: DiffFile): DiffLine[] {
  let lines = joined.get(file);
  if (!lines) joined.set(file, (lines = file.hunks.flatMap((h) => h.lines)));
  return lines;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bold: { fontWeight: '600' },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', paddingLeft: space.lg, paddingRight: space.xs },
  totals: { flexGrow: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  hunk: { paddingHorizontal: space.md, paddingVertical: 2 },
  pair: { flexDirection: 'row' },
  half: { flex: 1, flexDirection: 'row' },
  note: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, minHeight: 48, paddingVertical: space.sm },
  orphans: { padding: space.lg, paddingTop: space.xl, gap: space.xs },
  thread: { paddingHorizontal: space.sm, paddingVertical: space.sm },
  column: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' },
  card: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.md, borderCurve: 'continuous', padding: space.md, gap: space.sm },
  snippet: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.sm, overflow: 'hidden' },
});
