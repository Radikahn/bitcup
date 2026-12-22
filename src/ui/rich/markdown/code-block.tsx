import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { plural } from '@/lib/format';
import { Button, IconButton } from '../../controls';
import { Text } from '../../text';
import { radius, space, useColors } from '../../theme';
import { CodeText, useSegments } from '../code/code-text';
import { MAX_ROW, toRows } from '../code/lines';
import { useCodeMetrics, type CodeMetrics } from '../code/metrics';
import { copyText } from '../code/selection';
import { displayText, grammarFor, languageForName, languageLabel, LineHighlighter } from '../highlight';

/** Blocks aren't virtualised, so long ones start shortened. */
const PREVIEW_LINES = 60;

export function CodeBlock({ text, language: name, suggestion }: { text: string; language?: string; suggestion: boolean }) {
  const colors = useColors();
  const metrics = useCodeMetrics();
  const [all, setAll] = useState(false);
  const language = name && !suggestion ? languageForName(name) : undefined;
  const { lines, highlighter } = useMemo(() => {
    const source = toRows(text).lines;
    return { lines: source, highlighter: new LineHighlighter(grammarFor(language), source) };
  }, [text, language]);
  const shown = all ? lines : lines.slice(0, PREVIEW_LINES);
  return (
    <View style={[styles.block, { backgroundColor: suggestion ? colors.diffAdd : colors.surfaceRaised }]}>
      <View style={styles.header}>
        <Text variant="caption" color="textMuted" style={styles.title}>
          {suggestion ? 'Suggested change' : language ? languageLabel(language) : 'Code'}
        </Text>
        <IconButton icon="copy" label="Copy code" color="textMuted" onPress={() => void copyText(text)} />
      </View>
      <ScrollView horizontal contentContainerStyle={styles.code}>
        <View accessible accessibilityLabel={text}>
          {shown.map((line, i) => (
            <Line key={i} index={i} text={line.text} highlighter={highlighter} metrics={metrics} />
          ))}
        </View>
      </ScrollView>
      {shown.length < lines.length ? <Button kind="plain" title={`Show all ${plural(lines.length, 'line')}`} onPress={() => setAll(true)} /> : null}
    </View>
  );
}

function Line({ index, text, highlighter, metrics }: { index: number; text: string; highlighter: LineHighlighter; metrics: CodeMetrics }) {
  return <CodeText segments={useSegments(highlighter, index, displayText(text.slice(0, MAX_ROW)))} metrics={metrics} wrap={false} />;
}

const styles = StyleSheet.create({
  block: { borderRadius: radius.md, borderCurve: 'continuous', overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', paddingLeft: space.md },
  title: { flex: 1, fontWeight: '600' },
  code: { paddingHorizontal: space.md, paddingBottom: space.md },
});
