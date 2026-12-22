import { useMemo, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text as RNText, useWindowDimensions, View, type TextStyle } from 'react-native';

import type { Account, Rendered } from '@/api/models';
import { Button } from '../controls';
import { Icon } from '../icon';
import { Text } from '../text';
import { space, useColors } from '../theme';
import { MONO } from './code/metrics';
import { CodeBlock } from './markdown/code-block';
import { followLink } from './markdown/follow-link';
import { MarkdownImage } from './markdown/image';
import { MAX_LENGTH, parseMarkdown, type Block, type Inline, type ListItem } from './markdown/parse';

export { setTask } from './markdown/parse';

export interface MarkdownProps {
  /** Source text, or a Bitbucket rendered object (its `raw` is used). */
  content: string | Rendered;
  /** Repo context for relative links, images and #123 / commit references. `path` is the file the text comes from, if any. */
  repo?: { workspace: string; repo: string; ref?: string; path?: string };
  /** Toggling `- [ ]` items; omit for read-only checkboxes. `setTask` applies the change to the source. */
  onToggleTask?: (index: number, checked: boolean) => void;
  /** Used to name mentions when `content` has no `html` to read them from. */
  people?: (Account | null | undefined)[];
}

/** Rendering is not virtualised, so very long documents arrive in parts. */
const PART = 150;

/** Bitbucket-flavoured Markdown as native views. Safe for untrusted text. */
export function Markdown({ content, repo, onToggleTask, people }: MarkdownProps) {
  const source = typeof content === 'string' ? content : content.raw;
  const html = typeof content === 'string' ? undefined : content.html;
  const markup = typeof content === 'string' ? 'markdown' : (content.markup ?? 'markdown');
  const [parts, setParts] = useState(1);
  const { workspace, repo: slug, ref, path } = repo ?? {};
  const blocks = useMemo(
    () => (markup === 'markdown' ? parseMarkdown(source, { html, people, repo: workspace && slug ? { workspace, repo: slug, ref, path } : undefined }) : []),
    [source, html, markup, people, workspace, slug, ref, path],
  );
  // Creole only survives in old wikis. Unformatted is better than wrongly formatted.
  if (markup !== 'markdown') return <Text selectable>{source}</Text>;
  return (
    <View style={styles.blocks}>
      <Blocks blocks={blocks.slice(0, parts * PART)} onToggleTask={onToggleTask} />
      {blocks.length > parts * PART ? <Button kind="secondary" title="Show more" onPress={() => setParts(parts + 1)} /> : null}
      {source.length > MAX_LENGTH && blocks.length <= parts * PART ? (
        <Text variant="caption" color="textMuted">
          This text is too long to show in full.
        </Text>
      ) : null}
    </View>
  );
}

type BlocksProps = { blocks: Block[]; onToggleTask?: MarkdownProps['onToggleTask'] };
function Blocks({ blocks, onToggleTask }: BlocksProps) {
  const colors = useColors();
  return blocks.map((block, i) => {
    switch (block.type) {
      case 'paragraph':
        return <Paragraph key={i} content={block.content} />;
      case 'heading':
        return <Paragraph key={i} content={block.content} style={[styles.heading, HEADINGS[block.level - 1]]} heading />;
      case 'code':
        return <CodeBlock key={i} {...block} />;
      case 'quote':
        return (
          <View key={i} style={[styles.quote, { borderLeftColor: colors.border }]}>
            <Blocks blocks={block.blocks} onToggleTask={onToggleTask} />
          </View>
        );
      case 'list':
        return <List key={i} items={block.items} onToggleTask={onToggleTask} />;
      case 'table':
        return <Table key={i} table={block} />;
      case 'rule':
        return <View key={i} style={[styles.rule, { backgroundColor: colors.border }]} />;
    }
  });
}

const MAX_LIST_ITEMS = 200;
function List({ items, onToggleTask }: { items: ListItem[]; onToggleTask?: MarkdownProps['onToggleTask'] }) {
  const [all, setAll] = useState(false);
  const shown = all ? items : items.slice(0, MAX_LIST_ITEMS);
  return (
    <View style={styles.list}>
      {shown.map((item, i) => (
        <Item key={i} item={item} onToggleTask={onToggleTask} />
      ))}
      {shown.length < items.length ? <Button kind="plain" title={`Show all ${items.length} items`} onPress={() => setAll(true)} /> : null}
    </View>
  );
}

function Item({ item, onToggleTask }: { item: ListItem; onToggleTask?: MarkdownProps['onToggleTask'] }) {
  const { fontScale } = useWindowDimensions();
  const { task } = item;
  let marker: ReactNode = (
    <Text color="textMuted" style={[styles.marker, { minWidth: 18 * fontScale }]}>
      {item.marker}
    </Text>
  );
  if (task) {
    const box = <Icon name={task.checked ? 'checked' : 'unchecked'} color={task.checked ? 'accent' : 'textMuted'} size={20 * Math.min(fontScale, 1.6)} />;
    const label = plainText(item.blocks) || 'Task';
    marker = onToggleTask ? (
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={label}
        accessibilityState={{ checked: task.checked }}
        hitSlop={12}
        onPress={() => onToggleTask(task.index, !task.checked)}
        style={styles.check}>
        {box}
      </Pressable>
    ) : (
      <View accessible accessibilityRole="checkbox" accessibilityLabel={task.checked ? 'Done' : 'Not done'} accessibilityState={{ checked: task.checked, disabled: true }} style={styles.check}>
        {box}
      </View>
    );
  }
  return (
    <View style={styles.item}>
      {marker}
      <View style={styles.itemBody}>
        <Blocks blocks={item.blocks} onToggleTask={onToggleTask} />
      </View>
    </View>
  );
}

/** Text, with pictures lifted out onto their own lines. Neighbouring pictures, such as badges, share one. */
function Paragraph({ content, style, heading }: { content: Inline[]; style?: TextStyle | TextStyle[]; heading?: boolean }) {
  const groups: { images: boolean; runs: Inline[] }[] = [];
  for (const run of content) {
    const last = groups[groups.length - 1];
    const filler = run.type === 'break' || (run.type === 'text' && !run.text.trim());
    if (last && (last.images === (run.type === 'image') || (last.images && filler))) last.runs.push(run);
    else groups.push({ images: run.type === 'image', runs: [run] });
  }
  return groups.map((group, i) =>
    group.images ? (
      <View key={i} style={styles.images}>
        {group.runs.map((run, j) => (run.type === 'image' ? <MarkdownImage key={j} run={run} /> : null))}
      </View>
    ) : (
      // Headings start out large; growing as much as body text would break words apart.
      <Text key={i} selectable accessibilityRole={heading ? 'header' : undefined} maxFontSizeMultiplier={heading ? 2.2 : undefined} style={style}>
        <Runs runs={group.runs} />
      </Text>
    ),
  );
}

function Runs({ runs }: { runs: Inline[] }) {
  const colors = useColors();
  return runs.map((run, i) => {
    if (run.type === 'break') return '\n';
    if (run.type === 'image') return run.alt;
    const { link } = run;
    if (!link && !run.bold && !run.italic && !run.strike && !run.underline && !run.code && !run.mention) return run.text;
    return (
      <RNText
        key={i}
        accessibilityRole={link ? 'link' : undefined}
        onPress={link ? () => followLink(link) : undefined}
        style={[
          run.bold && styles.bold,
          run.italic && styles.italic,
          run.strike && styles.strike,
          run.underline && styles.underline,
          run.code && { fontFamily: MONO, fontSize: 14, backgroundColor: colors.surfaceRaised },
          run.mention && { color: colors.accent, fontWeight: '600' },
          link && { color: colors.accent },
        ]}>
        {run.text}
      </RNText>
    );
  });
}

const MAX_TABLE_ROWS = 60;
/** Columns are as wide as their longest cell, within reason, and the table scrolls sideways if it must. */
function Table({ table }: { table: Extract<Block, { type: 'table' }> }) {
  const colors = useColors();
  const { fontScale } = useWindowDimensions();
  const [all, setAll] = useState(false);
  const rows = all ? table.rows : table.rows.slice(0, MAX_TABLE_ROWS);
  const widths = table.header.map((cell, c) => {
    const longest = Math.max(...[cell, ...rows.map((row) => row[c] ?? [])].map((runs) => runs.reduce((sum, r) => sum + (r.type === 'text' ? r.text.length : r.type === 'image' ? 12 : 0), 0)));
    return Math.round(Math.min(Math.max(longest * 8.4 + 1, 28), 240) * fontScale) + space.md * 2;
  });
  const line = (cells: Inline[][], key: number, head = false) => (
    <View key={key} style={[styles.row, { borderTopColor: colors.border, borderTopWidth: head ? 0 : StyleSheet.hairlineWidth }, head && { backgroundColor: colors.surfaceRaised }]}>
      {widths.map((width, c) => (
        <View key={c} style={{ width, padding: space.md, paddingVertical: space.sm }}>
          <Paragraph content={cells[c] ?? []} style={[styles.cell, { textAlign: table.align[c] ?? 'left' }, head ? styles.bold : {}]} />
        </View>
      ))}
    </View>
  );
  return (
    <View>
      <ScrollView horizontal>
        <View style={[styles.table, { borderColor: colors.border }]}>
          {line(table.header, -1, true)}
          {rows.map((row, i) => line(row, i))}
        </View>
      </ScrollView>
      {rows.length < table.rows.length ? <Button kind="plain" title={`Show all ${table.rows.length} rows`} onPress={() => setAll(true)} /> : null}
    </View>
  );
}

const plainText = (blocks: Block[]): string =>
  blocks
    .flatMap((b) => ('content' in b ? b.content.map((r) => (r.type === 'text' ? r.text : r.type === 'image' ? r.alt : ' ')) : []))
    .join('')
    .trim();

const HEADINGS: TextStyle[] = [
  { fontSize: 24, lineHeight: 30, fontWeight: '700' },
  { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  { fontSize: 18, lineHeight: 24 },
  { fontSize: 16, lineHeight: 22 },
  { fontSize: 15, lineHeight: 20 },
  { fontSize: 15, lineHeight: 20 },
];

const styles = StyleSheet.create({
  blocks: { gap: space.md },
  bold: { fontWeight: '600' },
  italic: { fontStyle: 'italic' },
  strike: { textDecorationLine: 'line-through' },
  underline: { textDecorationLine: 'underline' },
  heading: { fontWeight: '600', marginTop: space.xs },
  quote: { borderLeftWidth: 3, paddingLeft: space.md, gap: space.sm },
  list: { gap: space.xs },
  item: { flexDirection: 'row', gap: space.xs },
  itemBody: { flex: 1, gap: space.xs },
  marker: { fontVariant: ['tabular-nums'] },
  check: { paddingTop: 1, paddingRight: space.xs },
  images: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: space.xs },
  table: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, overflow: 'hidden' },
  row: { flexDirection: 'row' },
  cell: { fontSize: 15, lineHeight: 20 },
});
