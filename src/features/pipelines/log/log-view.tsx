import { FlashList, type FlashListRef } from '@shopify/flash-list';
import * as Clipboard from 'expo-clipboard';
import { useHeaderHeight } from 'expo-router/react-navigation';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { KeyboardAvoidingView, Pressable, StyleSheet, TextInput, useColorScheme, View } from 'react-native';

import { plural } from '@/lib/format';
import { shareFile } from '@/lib/share-file';
import { type ColorToken, Glass, hapticSuccess, Icon, IconButton, radius, showError, space, Text, type ThemeColors, useColors } from '@/ui';
import type { AnsiColor, AnsiStyle, Span } from './ansi';
import { logText, type LogLine, type SectionName } from './log-buffer';

const SECTION_TITLES: Record<SectionName, string> = { setup: 'Setup', script: 'Script', teardown: 'Teardown' };

type Item = { section: SectionName } | { line: LogLine; index: number };

/** Lines interleaved with section headers, leaving out what is folded away. */
function layOut(lines: LogLine[], closed: Set<SectionName>): Item[] {
  const sectioned = lines.some((l) => l.starts);
  const items: Item[] = [];
  let section: SectionName = 'setup';
  lines.forEach((line, index) => {
    const starts = line.starts ?? (index === 0 && sectioned ? 'setup' : undefined);
    if (starts) {
      section = starts;
      items.push({ section });
    }
    if (!closed.has(section)) items.push({ line, index });
  });
  return items;
}

/** ANSI colours as theme colours, so they stay readable on either background. */
const inks: Record<AnsiColor, ColorToken> = { 0: 'textMuted', 1: 'danger', 2: 'success', 3: 'warning', 4: 'info', 5: 'info', 6: 'info', 7: 'text' };
const fills: Record<AnsiColor, ColorToken> = {
  0: 'surfaceRaised', 1: 'dangerSoft', 2: 'successSoft', 3: 'warningSoft', 4: 'infoSoft', 5: 'infoSoft', 6: 'infoSoft', 7: 'surfaceRaised',
};
// The theme has no magenta or cyan, and logs use both to tell things apart.
const extraInks = { light: { 5: '#8E2D8C', 6: '#0B6B78' }, dark: { 5: '#E79AE5', 6: '#6FD3E0' } } as const;

function spanStyle({ fg, bg, bold, dim, underline }: AnsiStyle, colors: ThemeColors, dark: boolean) {
  const extra = fg === 5 || fg === 6 ? extraInks[dark ? 'dark' : 'light'][fg] : undefined;
  return {
    // Dim text takes the muted ink: fading a colour would drop it below the contrast minimum.
    color: extra ?? (fg !== undefined ? colors[inks[fg]] : dim ? colors.textMuted : undefined),
    backgroundColor: bg === undefined ? undefined : colors[fills[bg]],
    fontWeight: bold ? ('700' as const) : undefined,
    textDecorationLine: underline ? ('underline' as const) : undefined,
  };
}

/** Splits spans so every occurrence of `needle` (lower case) can be marked. */
export function markMatches(spans: Span[], needle: string): (Span & { match?: boolean })[] {
  if (!needle) return spans;
  const text = spans.map((s) => s.text).join('').toLowerCase();
  const found: [number, number][] = [];
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + needle.length)) found.push([at, at + needle.length]);
  if (!found.length) return spans;

  const out: (Span & { match?: boolean })[] = [];
  let start = 0;
  for (const span of spans) {
    const end = start + span.text.length;
    let from = start;
    for (const [a, b] of found) {
      if (b <= from || a >= end) continue;
      if (a > from) out.push({ ...span, text: span.text.slice(from - start, a - start) });
      const stop = Math.min(b, end);
      out.push({ ...span, text: span.text.slice(Math.max(a, from) - start, stop - start), match: true });
      from = stop;
    }
    if (from < end) out.push({ ...span, text: span.text.slice(from - start) });
    start = end;
  }
  return out;
}

export function LogView({ lines, running, name, header }: { lines: LogLine[]; running: boolean; name: string; header?: React.ReactNode }) {
  const colors = useColors();
  const headerHeight = useHeaderHeight();
  const dark = useColorScheme() === 'dark';
  const list = useRef<FlashListRef<Item>>(null);
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState(0);
  const [follow, setFollow] = useState(running);
  const [closed, setClosed] = useState(new Set<SectionName>());

  const needle = query.toLowerCase();
  // Searching looks everywhere, including folded sections.
  const items = layOut(lines, needle ? new Set() : closed);
  const matches = needle ? items.flatMap((item, i) => ('line' in item && item.line.text.toLowerCase().includes(needle) ? [i] : [])) : [];
  const at = Math.min(current, Math.max(0, matches.length - 1));

  useEffect(() => {
    if (follow && !needle) list.current?.scrollToEnd({ animated: false });
  }, [follow, needle, items.length]);

  const reveal = (match: number) => void list.current?.scrollToIndex({ index: matches[match], viewPosition: 0.3, animated: false });
  const revealFirst = useEffectEvent(() => {
    if (matches.length) reveal(0);
  });
  // Each new search goes to its first match, which may be far from what is on screen.
  useEffect(() => {
    if (needle) revealFirst();
  }, [needle]);

  const show = (match: number) => {
    setCurrent(match);
    setFollow(false);
    reveal(match);
  };
  const step = (by: number) => matches.length && show((at + by + matches.length) % matches.length);

  const toEnd = () => {
    setFollow(running);
    list.current?.scrollToEnd({ animated: false });
  };
  const copy = async () => {
    try {
      await Clipboard.setStringAsync(logText(lines));
      hapticSuccess();
    } catch (error) {
      showError("Couldn't copy the log", error);
    }
  };
  const share = async () => {
    try {
      await shareFile(`${name.replace(/[^\w.-]+/g, '-')}.log`, (file) => file.write(logText(lines)), { mimeType: 'text/plain', UTI: 'public.plain-text' });
    } catch (error) {
      showError("Couldn't share the log", error);
    }
  };

  return (
    // Shrinks the list above the keyboard, so a match is never scrolled to behind it.
    <KeyboardAvoidingView behavior="padding" keyboardVerticalOffset={headerHeight} style={styles.flex}>
      <View style={[styles.bar, { backgroundColor: colors.background }]}>
        {header}
        <View style={styles.tools}>
          <Glass style={styles.search}>
            <Icon name="search" size={16} />
            <TextInput
              accessibilityLabel="Search log"
              placeholder="Search log"
              placeholderTextColor={colors.textMuted}
              value={query}
              onChangeText={(text) => {
                setQuery(text);
                setCurrent(0);
                if (text) setFollow(false);
              }}
              onSubmitEditing={() => matches.length && show(at)}
              returnKeyType="search"
              autoCapitalize="none"
              autoCorrect={false}
              clearButtonMode="while-editing"
              style={[styles.input, { color: colors.text }]}
            />
          </Glass>
          {needle ? (
            <>
              <Text variant="caption" color="textMuted" accessibilityLiveRegion="polite">
                {matches.length ? `${at + 1}/${matches.length}` : 'No matches'}
              </Text>
              <IconButton icon="arrowUp" label="Previous match" onPress={() => step(-1)} />
              <IconButton icon="arrowDown" label="Next match" onPress={() => step(1)} />
            </>
          ) : (
            <>
              <IconButton icon="jumpToEnd" label="Jump to end" onPress={toEnd} />
              <IconButton icon="copy" label="Copy log" onPress={() => void copy()} />
              <IconButton icon="share" label="Share log" onPress={() => void share()} />
            </>
          )}
        </View>
        {running ? (
          <View style={styles.status}>
            <Text variant="caption" color="textMuted" style={styles.flex}>
              {follow ? 'Following new output' : `Running · ${plural(lines.length, 'line')}`}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={follow ? 'Stop following' : 'Follow new output'}
              hitSlop={13}
              onPress={() => (follow ? setFollow(false) : toEnd())}>
              <Text variant="caption" color="accent" style={styles.bold}>
                {follow ? 'Pause' : 'Follow'}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
      <FlashList
        ref={list}
        data={items}
        extraData={`${needle} ${at}`}
        style={[styles.sheet, { backgroundColor: colors.surface }]}
        contentContainerStyle={styles.content}
        keyExtractor={(item) => ('section' in item ? item.section : String(item.index))}
        getItemType={(item) => ('section' in item ? 'section' : 'line')}
        // A drag means the reader is looking at something: stop pulling them to the end.
        onScrollBeginDrag={() => setFollow(false)}
        onContentSizeChange={() => follow && !needle && list.current?.scrollToEnd({ animated: false })}
        keyboardDismissMode="on-drag"
        renderItem={({ item, index }) =>
          'section' in item ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${SECTION_TITLES[item.section]} section`}
              accessibilityState={{ expanded: !closed.has(item.section) }}
              onPress={() => {
                const next = new Set(closed);
                if (!next.delete(item.section)) next.add(item.section);
                setClosed(next);
                setFollow(false);
              }}
              style={[styles.section, { backgroundColor: colors.surfaceRaised }]}>
              <Icon name={closed.has(item.section) ? 'chevron' : 'arrowDown'} size={12} />
              <Text variant="label">{SECTION_TITLES[item.section]}</Text>
            </Pressable>
          ) : (
            <Text
              variant="mono"
              selectable
              style={[styles.line, matches[at] === index && { backgroundColor: colors.accentSoft }, item.line.text.startsWith('+ ') && styles.bold]}>
              {markMatches(item.line.spans, needle).map((span, i) => (
                <Text
                  key={i}
                  variant="mono"
                  style={[spanStyle(span, colors, dark), span.match && { backgroundColor: colors.warningSoft, color: colors.warning }]}>
                  {span.text}
                </Text>
              ))}
            </Text>
          )
        }
      />
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bold: { fontWeight: '700' },
  bar: { paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.sm },
  tools: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  status: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.xs },
  search: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.md, borderRadius: radius.full },
  input: { flex: 1, minHeight: 44, fontSize: 16 },
  sheet: { borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, borderCurve: 'continuous' },
  content: { paddingVertical: space.sm, paddingBottom: space.xxl },
  section: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, paddingHorizontal: space.md, marginVertical: space.xs },
  line: { paddingHorizontal: space.md },
});
