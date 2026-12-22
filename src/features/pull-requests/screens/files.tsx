import { FlashList } from '@shopify/flash-list';
import { useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ApiError } from '@/api/errors';
import type { Comment, DiffStat, PullRequest } from '@/api/models';
import { useClient } from '@/auth/session-provider';
import { plural } from '@/lib/format';
import { useQueryParams } from '@/lib/query-params';
import { Button, EmptyState, ErrorState, type IconName, InlineError, ListPane, Loading, PaneSeparator, Row, sfSymbol, space, Text, TextField, useColors } from '@/ui';
import { DiffView, toThreads, type DiffAnchor } from '@/ui/rich';
import { ComposerSheet } from '../components/sheet';
import { PullRequestThread } from '../components/threads';
import { refuseIfMoved, useCommentActions } from '../mutations';
import { keys, useComments, useDiff, useDiffStat, usePullRequest } from '../queries';
import { draftKeyFor, usePullRequestRoute } from '../route';

/** Past this, the whole diff is slow to fetch and draw, so files open one at a time. */
const MAX_LINES = 6000;
const MAX_FILES = 200;

export const filePath = (f: DiffStat) => f.new?.path ?? f.old?.path ?? '';

export function PullRequestFiles() {
  const ref = usePullRequestRoute();
  const { path: linked } = useQueryParams<'path'>();
  const [target, setTarget] = useState<{ path?: string; visit: number }>({ path: linked, visit: 0 });
  const [listing, setListing] = useState(false);
  const [writing, setWriting] = useState<DiffAnchor | null>(null);

  const line = writing?.to ?? writing?.from;

  const pullRequest = usePullRequest(ref);
  const pr = pullRequest.data;
  const stat = useDiffStat(ref, pr);
  const files = stat.data ?? [];
  const lines = files.reduce((sum, f) => sum + f.lines_added + f.lines_removed, 0);
  const large = files.length > MAX_FILES || lines > MAX_LINES;
  // Wait for the file list: it decides whether to load everything or one file. If it fails, try everything.
  const whole = useDiff(ref, pr, { enabled: !stat.isPending && !large });
  const tooSlow = whole.error instanceof ApiError && whole.error.status === 555;
  const oneAtATime = large || (tooSlow && files.length > 0);
  // With only its new name, a renamed file would come back as an entirely new one.
  const renamed = files.find((f) => f.status === 'renamed' && filePath(f) === target.path)?.old?.path;
  const names = [target.path, renamed].filter((name) => name !== undefined);
  const single = useDiff(ref, pr, { paths: names, enabled: oneAtATime && !!target.path });
  const diff = oneAtATime ? single : whole;
  const comments = useComments(ref);
  const threads = toThreads(comments.data ?? []).filter(([root]) => root.inline && (!oneAtATime || names.includes(root.inline.path)));
  const { add } = useCommentActions(ref);
  const client = useClient();
  const queryClient = useQueryClient();

  /** The line number belongs to the version that was tapped, and the diff can change under the sheet. */
  const [seen, setSeen] = useState(pr);
  const write = (anchor: DiffAnchor) => {
    setSeen(pr);
    setWriting(anchor);
  };
  const send = async (markdown: string) => {
    if (line) {
      try {
        await refuseIfMoved(client, queryClient, ref, seen);
      } catch (moved) {
        setSeen(queryClient.getQueryData<PullRequest>(keys.detail(ref)));
        throw moved;
      }
    }
    return add(markdown, { inline: writing! });
  };

  const open = (path: string) => {
    setTarget(({ visit }) => ({ path, visit: visit + 1 }));
    setListing(false);
  };
  const showList = listing || (oneAtATime && !target.path);
  const error = pullRequest.error ?? diff.error;

  let body;
  if (showList && files.length) body = <FileList files={files} comments={comments.data ?? []} note={oneAtATime ? 'This is a large change, so files open one at a time.' : undefined} onSelect={open} />;
  else if (error && !diff.data) body = <ErrorState error={error} onRetry={() => void (pullRequest.error ? pullRequest.refetch() : diff.refetch())} />;
  else if (diff.data === undefined) body = <Loading />;
  else if (!diff.data.trim()) body = <EmptyState title="No changes to show" message="The branches have the same content, or only binary files or permissions changed." icon="file" />;
  else {
    body = (
      <DiffView
        key={`${target.visit}${target.path ?? ''}`}
        diff={diff.data}
        initialPath={target.path}
        comments={threads.flat()}
        renderThread={(thread) => <PullRequestThread pullRequest={ref} thread={thread} revision={pr?.source.commit?.hash} />}
        onPressLine={write}
        onRefresh={() => Promise.all([pullRequest.refetch(), stat.refetch(), comments.refetch()])}
        header={
          <View style={styles.header}>
            {stat.data ? (
              <Text variant="caption" color="textMuted">
                {oneAtATime ? target.path : `${plural(files.length, 'file')} changed`}. Tap a line to comment on it.
              </Text>
            ) : null}
            {comments.isError ? <InlineError error={comments.error} onRetry={() => void comments.refetch()} /> : null}
            {target.path ? <Button kind="plain" icon="comment" title="Comment on this file" onPress={() => write({ path: target.path! })} /> : null}
          </View>
        }
      />
    );
  }
  return (
    <>
      <Stack.Screen options={{ title: 'Files' }} />
      {files.length ? (
        <Stack.Toolbar placement="right">
          <Stack.Toolbar.Button
            icon={showList ? sfSymbol('code') : 'list.bullet'}
            accessibilityLabel={showList ? 'Show changes' : 'Jump to a file'}
            disabled={showList && oneAtATime && !target.path}
            onPress={() => setListing(!listing)}
          />
        </Stack.Toolbar>
      ) : null}
      {body}
      <ComposerSheet
        visible={!!writing}
        title={line ? `Comment on line ${line}` : 'Comment on file'}
        context={writing?.path}
        draftKey={writing ? `${draftKeyFor(ref)}-${writing.path}:${writing.from ?? ''}:${writing.to ?? ''}` : undefined}
        repo={{ ...ref, ref: pr?.source.commit?.hash }}
        onSubmit={send}
        onClose={() => setWriting(null)}
      />
    </>
  );
}

const CHANGE: Record<string, { icon: IconName; label: string }> = {
  added: { icon: 'add', label: 'Added' },
  removed: { icon: 'delete', label: 'Deleted' },
  renamed: { icon: 'edit', label: 'Renamed' },
  modified: { icon: 'file', label: 'Changed' },
};
export function FileList({ files, comments = [], note, onSelect }: { files: DiffStat[]; comments?: Comment[]; note?: string; onSelect?: (path: string) => void }) {
  const colors = useColors();
  const [text, setText] = useState('');
  const words = text.trim().toLowerCase();
  const shown = words ? files.filter((f) => filePath(f).toLowerCase().includes(words)) : files;
  return (
    <FlashList
      data={shown}
      style={{ backgroundColor: colors.background }}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyExtractor={filePath}
      ItemSeparatorComponent={PaneSeparator}
      ListEmptyComponent={<EmptyState title="No files found" icon="file" />}
      ListHeaderComponent={
        <View style={styles.header}>
          {note ? <Text color="textMuted">{note}</Text> : null}
          {files.length > 8 ? <TextField label="Find a file" value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false} /> : null}
        </View>
      }
      renderItem={({ item, index }) => {
        const path = filePath(item);
        const { icon, label } = CHANGE[item.status] ?? { icon: 'error', label: item.status.replace(/_/g, ' ') };
        const count = comments.filter((c) => c.inline?.path === path && !c.deleted).length;
        const moved = item.status === 'renamed' ? ` from ${item.old?.path}` : '';
        return (
          <ListPane first={index === 0} last={index === shown.length - 1}>
            <Row
              leading={icon}
              title={path}
              titleLines={3}
              subtitle={`${label}${moved}, +${item.lines_added} −${item.lines_removed}${count ? `, ${plural(count, 'comment')}` : ''}`}
              onPress={onSelect && (() => onSelect(path))}
            />
          </ListPane>
        );
      }}
    />
  );
}
const styles = StyleSheet.create({ header: { gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.md, alignItems: 'stretch' } });
