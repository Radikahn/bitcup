import { Link } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';

import { links } from '@/lib/links';
import { Icon, radius, space, Text, useColors } from '@/ui';
import type { CodeMatch, MatchedChunk } from './code-search';
import { findAll, Highlighted } from './highlight';

/** The lines of one chunk, each with its number and the ranges to mark. */
export function chunkLines(chunk: MatchedChunk, term: string) {
  return chunk.source_code
    .replace(/\n$/, '')
    .split('\n')
    .map((text, i) => {
      const number = chunk.line_range.start + i;
      const marked = chunk.matched_ranges.filter((r) => r[0] === number).map(([, a, b]): [number, number] => [a, b]);
      // Bitbucket only marks whole words, and sometimes nothing at all.
      return { number, text, ranges: marked.length ? marked : findAll(text, term) };
    });
}

export function CodeResult({ workspace, file, term, onOpen }: { workspace: string; file: CodeMatch; term: string; onOpen: () => void }) {
  const colors = useColors();
  return (
    <View style={[styles.file, { backgroundColor: colors.surface }]}>
      <View style={styles.header} accessible accessibilityRole="header">
        <Icon name="file" size={16} />
        <View style={styles.flex}>
          <Text variant="label" numberOfLines={2}>
            {file.path}
          </Text>
          <Text variant="caption" color="textMuted">
            {[file.repo, file.branch_or_tag_name, file.language].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </View>
      {file.matched_chunks.map((chunk, i) => {
        const lines = chunkLines(chunk, term);
        const line = chunk.matched_line_numbers[0] ?? lines.find((l) => l.ranges.length)?.number ?? chunk.line_range.start;
        const body = (
          <Pressable
            disabled={!file.repo}
            accessibilityRole="link"
            accessibilityLabel={`${file.path}, line ${line}: ${lines.find((l) => l.number === line)?.text.trim() ?? ''}`}
            onPress={onOpen}>
            <View style={[styles.chunk, { backgroundColor: colors.background, borderColor: colors.border }]}>
              {lines.map((l) => (
                <View key={l.number} style={styles.line}>
                  <Text variant="mono" color="textMuted" style={styles.number}>
                    {l.number}
                  </Text>
                  <Text variant="mono" style={styles.flex} numberOfLines={2}>
                    <Highlighted text={l.text.replace(/\t/g, '  ')} ranges={tabAdjusted(l.text, l.ranges)} />
                  </Text>
                </View>
              ))}
            </View>
          </Pressable>
        );
        return file.repo ? (
          <Link key={i} href={links.file({ workspace, repo: file.repo }, file.path, file.version, line)} asChild>
            {body}
          </Link>
        ) : (
          <View key={i}>{body}</View>
        );
      })}
    </View>
  );
}

/** Tabs are shown as two spaces, which shifts every column after them. */
function tabAdjusted(text: string, ranges: [number, number][]): [number, number][] {
  const shift = (column: number) => column + (text.slice(0, column).match(/\t/g)?.length ?? 0);
  return ranges.map(([a, b]) => [shift(a), shift(b)]);
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  file: { padding: space.lg, gap: space.sm },
  header: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  chunk: { borderRadius: radius.sm, borderWidth: StyleSheet.hairlineWidth, padding: space.sm, minHeight: 44, justifyContent: 'center' },
  line: { flexDirection: 'row', gap: space.sm },
  number: { minWidth: 28, textAlign: 'right' },
});
