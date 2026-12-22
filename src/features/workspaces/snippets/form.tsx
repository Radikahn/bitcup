import { useQueries, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ApiError } from '@/api/errors';
import { useClient } from '@/auth/session-provider';
import { links } from '@/lib/links';
import { Button, ChipPicker, confirm, ErrorState, hapticSuccess, Loading, QueryScreen, radius, Screen, showError, space, Text, TextField, useColors } from '@/ui';
import { fileNameError, isBinary, saveSnippet, useSnippet, type Snippet, type SnippetDraft } from './api';

export function NewSnippet() {
  const { workspace } = useLocalSearchParams<{ workspace: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'New snippet' }} />
      <Screen>
        <SnippetForm workspace={workspace} />
      </Screen>
    </>
  );
}

export function EditSnippet() {
  const { workspace, id } = useLocalSearchParams<{ workspace: string; id: string }>();
  const snippet = useSnippet(workspace, id);
  return (
    <>
      <Stack.Screen options={{ title: 'Edit snippet' }} />
      <QueryScreen query={snippet}>{(data) => <LoadFiles workspace={workspace} snippet={data} />}</QueryScreen>
    </>
  );
}

interface Original {
  name: string;
  /** Null for files that can't be edited as text. */
  content: string | null;
}

function LoadFiles({ workspace, snippet }: { workspace: string; snippet: Snippet }) {
  const client = useClient();
  const files = Object.entries(snippet.files ?? {});
  const contents = useQueries({
    queries: files.map(([, file]) => ({
      queryKey: ['snippet-file', file.links.self.href],
      queryFn: () => client.getText(file.links.self.href),
      staleTime: Infinity,
    })),
  });
  const failed = contents.find((c) => c.error);
  if (failed) return <ErrorState error={failed.error} onRetry={() => contents.forEach((c) => void c.refetch())} />;
  if (contents.some((c) => c.data === undefined)) return <Loading />;
  const originals = files.map(([name], i): Original => ({ name, content: isBinary(contents[i].data!) ? null : contents[i].data! }));
  return <SnippetForm workspace={workspace} snippet={snippet} originals={originals} />;
}

interface Field {
  key: number;
  name: string;
  content: string | null;
  original?: Original;
}

/** What to send: changed files as parts, and old names that no longer exist as deletions. */
export function changes(fields: Pick<Field, 'name' | 'content' | 'original'>[], originals: Original[]): Pick<SnippetDraft, 'files' | 'removed'> {
  const files = fields
    .filter((f): f is typeof f & { content: string } => f.content !== null)
    .filter((f) => !f.original || f.original.name !== f.name.trim() || f.original.content !== f.content)
    .map((f) => ({ name: f.name.trim(), content: f.content }));
  const kept = new Set(fields.map((f) => f.name.trim()));
  return { files, removed: originals.map((o) => o.name).filter((name) => !kept.has(name)) };
}

function SnippetForm({ workspace, snippet, originals = [] }: { workspace: string; snippet?: Snippet; originals?: Original[] }) {
  const client = useClient();
  const cache = useQueryClient();
  const colors = useColors();
  const [title, setTitle] = useState(snippet?.title ?? '');
  const [isPrivate, setPrivate] = useState(snippet?.is_private ?? true);
  const [fields, setFields] = useState<Field[]>(() =>
    originals.length ? originals.map((o, i) => ({ key: i, ...o, original: o })) : [{ key: 0, name: '', content: '' }],
  );
  const [busy, setBusy] = useState(false);

  const names = fields.map((f) => f.name);
  const valid = fields.length > 0 && fields.every((f) => f.content === null || (!fileNameError(f.name, names) && f.content !== ''));
  const update = (key: number, value: Partial<Field>) => setFields((all) => all.map((f) => (f.key === key ? { ...f, ...value } : f)));

  const save = async () => {
    // Publishing is the one change that can't be taken back.
    if (!isPrivate && snippet?.is_private !== false) {
      const ok = await confirm({
        title: 'Publish a public snippet?',
        message: 'Anyone on the internet can read it, including its files and history, without signing in.',
        action: 'Publish publicly',
        destructive: true,
      });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const saved = await saveSnippet(client, workspace, { title: title.trim(), isPrivate, ...changes(fields, originals) }, snippet?.id);
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['snippets', workspace] }),
        cache.invalidateQueries({ queryKey: ['snippet', workspace, saved.id] }),
      ]);
      hapticSuccess();
      if (snippet) router.back();
      else router.replace(links.snippet(workspace, saved.id));
    } catch (error) {
      showError("Couldn't save the snippet", error instanceof ApiError ? error : new Error('Try again.'));
      setBusy(false);
    }
  };

  return (
    <>
      <View style={styles.group}>
        <Text variant="caption" color="textMuted">
          Visibility
        </Text>
        <ChipPicker
          label="Visibility"
          options={[
            { value: 'private', label: 'Private' },
            { value: 'public', label: 'Public' },
          ]}
          value={isPrivate ? 'private' : 'public'}
          onChange={(v) => setPrivate(v === 'private')}
        />
        <View accessibilityLiveRegion="polite" style={[styles.notice, { backgroundColor: isPrivate ? colors.surfaceRaised : colors.warningSoft }]}>
          <Text variant="caption" color={isPrivate ? 'textMuted' : 'warning'}>
            {isPrivate ? 'Only workspace members can see it.' : 'Public: anyone on the internet can see it.'}
          </Text>
        </View>
      </View>

      <TextField label="Title" value={title} onChangeText={setTitle} />

      {fields.map((field, i) => (
        <View key={field.key} style={[styles.file, { borderColor: colors.border }]}>
          <TextField
            label={`File ${i + 1} name`}
            placeholder="notes.md"
            autoCapitalize="none"
            autoCorrect={false}
            editable={field.content !== null}
            value={field.name}
            onChangeText={(name) => update(field.key, { name })}
            error={field.name ? fileNameError(field.name, names) : undefined}
          />
          {field.content === null ? (
            <Text variant="caption" color="textMuted">
              This file isn’t text, so it can only be removed.
            </Text>
          ) : (
            <TextField
              label={`File ${i + 1} contents`}
              multiline
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              value={field.content}
              onChangeText={(content) => update(field.key, { content })}
              style={styles.code}
            />
          )}
          {fields.length > 1 ? (
            <Button
              kind="plain"
              title={`Remove file ${i + 1}`}
              onPress={() => {
                const drop = () => setFields((all) => all.filter((f) => f.key !== field.key));
                if (!field.content) drop();
                else void confirm({ title: `Remove ${field.name || 'this file'}?`, action: 'Remove', destructive: true }).then((ok) => ok && drop());
              }}
            />
          ) : null}
        </View>
      ))}
      <Button
        kind="secondary"
        icon="add"
        title="Add file"
        onPress={() => setFields((all) => [...all, { key: Math.max(0, ...all.map((f) => f.key)) + 1, name: '', content: '' }])}
      />
      <Button title={snippet ? 'Save' : isPrivate ? 'Create private snippet' : 'Create public snippet'} onPress={() => void save()} loading={busy} disabled={!valid} />
    </>
  );
}

const styles = StyleSheet.create({
  group: { gap: space.sm },
  notice: { paddingHorizontal: space.lg, paddingVertical: space.md, borderRadius: radius.md, borderCurve: 'continuous' },
  file: { gap: space.sm, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.lg },
  code: { fontFamily: 'Menlo', fontSize: 14 },
});
