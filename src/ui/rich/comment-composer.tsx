import { usePreventRemove } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { KeyboardExtender } from 'react-native-keyboard-controller';

import { Button, ChipPicker, confirm, IconButton, showError } from '../controls';
import { Glass } from '../glass';
import type { IconName } from '../icon';
import { straighten } from '../smart-punctuation';
import { Text } from '../text';
import { radius, space, useColors } from '../theme';
import { draftOwner, getDraft, setDraft } from './composer/drafts';
import { block, link, list, wrap, type Edited, type Selection } from './composer/format';
import { Markdown, type MarkdownProps } from './markdown';

export interface CommentComposerProps {
  initialValue?: string;
  placeholder?: string;
  submitTitle?: string;
  /** Resolve to close and clear; reject to keep the draft and show the error. */
  onSubmit: (markdown: string) => Promise<unknown>;
  onCancel?: () => void;
  autoFocus?: boolean;
  /** Keeps unsent text under this name if the composer unmounts, e.g. `pr-12-reply-34`. */
  draftKey?: string;
  /** The code being commented on, which a new suggestion starts from. Null hides the suggestion button. */
  suggestion?: string | null;
  /** Resolves links in the preview. */
  repo?: MarkdownProps['repo'];
}

/** Markdown editor with a formatting bar on the keyboard and a preview. */
export function CommentComposer({
  initialValue = '',
  placeholder = 'Write a comment',
  submitTitle = 'Comment',
  onSubmit,
  onCancel,
  autoFocus,
  draftKey,
  suggestion = '',
  repo,
}: CommentComposerProps) {
  const colors = useColors();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const [owner] = useState(draftOwner);
  const [value, setValue] = useState(() => getDraft(draftKey, owner) ?? initialValue);
  const [mode, setMode] = useState<'write' | 'preview'>('write');
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  // The bar has to be ready before the field takes focus. If it joins a keyboard that is already up,
  // the keyboard resizes and the page scrolls twice, which hides the field.
  const [barReady, setBarReady] = useState(!!autoFocus);
  const [selection, setSelection] = useState<Selection>({ start: value.length, end: value.length });
  // Set only to move the cursor after formatting; otherwise the native field owns it.
  const [moveTo, setMoveTo] = useState<Selection>();
  const dirty = value !== initialValue && value.trim() !== '';

  const change = (text: string) => {
    setValue(text);
    setDraft(draftKey, text === initialValue ? undefined : text, owner);
  };
  const discard = () => confirm({ title: 'Discard your text?', message: "It hasn't been sent.", action: 'Discard', destructive: true });

  // Not while sending: a successful submit often closes the screen itself.
  usePreventRemove(dirty && !busy, ({ repeat }) => {
    void discard().then((yes) => {
      if (!yes) return;
      change(initialValue);
      repeat();
    });
  });

  const submit = async () => {
    setBusy(true);
    try {
      await onSubmit(value.trim());
      change('');
      setDraft(draftKey, undefined, owner);
      setMode('write');
    } catch (error) {
      showError("Couldn't send", error);
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    if (dirty && !(await discard())) return;
    change(initialValue);
    onCancel?.();
  };
  const apply = ({ text, selection: next }: Edited) => {
    change(text);
    setSelection(next);
    setMoveTo(next);
    input.current?.focus();
  };

  const tools: { icon: IconName; label: string; run: () => Edited }[] = [
    { icon: 'bold', label: 'Bold', run: () => wrap(value, selection, '**') },
    { icon: 'italic', label: 'Italic', run: () => wrap(value, selection, '_') },
    { icon: 'code', label: 'Code', run: () => wrap(value, selection, '`') },
    { icon: 'codeBlock', label: 'Code block', run: () => block(value, selection) },
    { icon: 'link', label: 'Link', run: () => link(value, selection) },
    { icon: 'list', label: 'List', run: () => list(value, selection) },
  ];
  if (suggestion !== null) tools.push({ icon: 'suggestion', label: 'Suggest a change', run: () => block(value, selection, 'suggestion', suggestion) });
  const bar = (
    <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tools}>
      {tools.map((tool) => (
        <IconButton key={tool.label} icon={tool.icon} label={tool.label} color="text" onPress={() => apply(tool.run())} />
      ))}
    </ScrollView>
  );

  return (
    <View style={styles.composer}>
      <View style={styles.bar}>
        <ChipPicker
          label="Composer mode"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'write', label: 'Write' },
            { value: 'preview', label: 'Preview' },
          ]}
        />
        <View style={styles.actions}>
          {onCancel ? <Button title="Cancel" kind="plain" disabled={busy} onPress={() => void cancel()} /> : null}
          <Button title={submitTitle} loading={busy} disabled={!value.trim() || (initialValue !== '' && !dirty)} onPress={() => void submit()} />
        </View>
      </View>
      {mode === 'write' ? (
        <Glass style={[styles.field, { borderColor: focused ? colors.accent : 'transparent' }]}>
          <TextInput
            ref={input}
            accessibilityLabel={placeholder}
            placeholder={placeholder}
            placeholderTextColor={colors.textMuted}
            multiline
            // It grows with its text and the page scrolls, so there is never a scroller in a scroller.
            scrollEnabled={false}
            autoFocus={autoFocus}
            editable={!busy}
            value={value}
            selection={moveTo}
            // Comments carry code and suggestions, which are applied as they are.
            onChangeText={(text) => change(straighten(value, text))}
            onSelectionChange={(e) => {
              setSelection(e.nativeEvent.selection);
              setMoveTo(undefined);
            }}
            onTouchStart={() => setBarReady(true)}
            onTouchCancel={() => setBarReady(focused)}
            onFocus={() => {
              setFocused(true);
              setBarReady(true);
            }}
            onBlur={() => {
              setFocused(false);
              setBarReady(false);
            }}
            selectionColor={colors.accent}
            style={[styles.input, { color: busy ? colors.textMuted : colors.text }]}
          />
        </Glass>
      ) : (
        <View style={[styles.preview, { borderColor: colors.border }]}>{value.trim() ? <Markdown content={value} repo={repo} /> : <Text color="textMuted">Nothing to preview</Text>}</View>
      )}
      {Platform.OS === 'ios' ? (
        // The bar is drawn on the keyboard; its place here must not take up room.
        <View style={styles.host}>
          <KeyboardExtender enabled={barReady && mode === 'write'}>{bar}</KeyboardExtender>
        </View>
      ) : focused && mode === 'write' ? (
        bar
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  composer: { gap: space.sm },
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' },
  field: { borderWidth: 1.5, borderRadius: radius.md },
  input: { minHeight: 96, fontSize: 16, padding: space.lg, paddingTop: space.md, textAlignVertical: 'top' },
  preview: { minHeight: 96, borderWidth: 1, borderStyle: 'dashed', borderRadius: radius.md, borderCurve: 'continuous', padding: space.lg },
  host: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  tools: { flexGrow: 1, justifyContent: 'space-evenly', paddingHorizontal: space.xl },
});
