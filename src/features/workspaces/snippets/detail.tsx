import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { useApiQuery, usePagedQuery } from '@/api/hooks';
import type { Comment } from '@/api/models';
import { useClient, useSession } from '@/auth/session-provider';
import { fullDate, shortHash, timeAgo } from '@/lib/format';
import { Button, ButtonRow, confirm, EmptyState, hapticSuccess, InlineError, Loading, PagedList, QueryScreen, Row, Section, showError, space, Text } from '@/ui';
import { CodeView, CommentComposer, CommentThread, toThreads } from '@/ui/rich';
import { isBinary, isWatching, snippetPath, useSnippet, useSnippetFile, type Snippet, type SnippetRevision } from './api';
import { Visibility } from './list';
import { routes } from '../routes';

type Params = { workspace: string; id: string; revision?: string };

export function SnippetDetail() {
  const { workspace, id, revision } = useLocalSearchParams<Params>();
  const snippet = useSnippet(workspace, id, revision);
  return (
    <>
      <Stack.Screen options={{ title: revision ? `Revision ${shortHash(revision)}` : 'Snippet' }} />
      <QueryScreen query={snippet}>{(data) => <Detail workspace={workspace} snippet={data} revision={revision} />}</QueryScreen>
    </>
  );
}

function Detail({ workspace, snippet, revision }: { workspace: string; snippet: Snippet; revision?: string }) {
  const me = useSession().user.uuid;
  const client = useClient();
  const cache = useQueryClient();
  const [deleting, setDeleting] = useState(false);
  const files = Object.entries(snippet.files ?? {});
  const mine = snippet.creator?.uuid === me;

  const share = () =>
    Share.share({ url: snippet.links.html.href }).catch((error) => showError("Couldn't share the link", error));

  const remove = async () => {
    const ok = await confirm({ title: 'Delete this snippet?', message: 'Its files, history and comments go with it.', action: 'Delete', destructive: true });
    if (!ok) return;
    setDeleting(true);
    try {
      await client.delete(snippetPath(workspace, snippet.id));
      await cache.invalidateQueries({ queryKey: ['snippets', workspace] });
      hapticSuccess();
      router.back();
    } catch (error) {
      showError("Couldn't delete the snippet", error);
      setDeleting(false);
    }
  };

  return (
    <>
      <View style={styles.heading}>
        <Text variant="title" selectable>
          {snippet.title || 'Untitled snippet'}
        </Text>
        <Visibility isPrivate={snippet.is_private} />
        <Text variant="caption" color="textMuted">
          {[snippet.creator?.display_name, `updated ${timeAgo(snippet.updated_on)}`].filter(Boolean).join(' · ')}
        </Text>
      </View>

      <Section
        title="Files"
        footer={snippet.is_private ? 'Only workspace members can open this snippet.' : 'This snippet is public: anyone with the link can see it.'}>
        {files.map(([name, file]) => (
          <Row
            key={name}
            leading="file"
            title={name}
            href={routes.snippetFile(workspace, snippet.id, name, file.links.self.href)}
          />
        ))}
      </Section>

      {revision ? null : (
        <>
          <ButtonRow>
            <Button kind="secondary" icon="share" title="Share link" onPress={() => void share()} />
            <WatchButton workspace={workspace} id={snippet.id} />
            <Button kind="secondary" icon="history" title="History" onPress={() => router.push(routes.snippetHistory(workspace, snippet.id))} />
            {mine ? (
              <>
                <Button kind="secondary" icon="edit" title="Edit" onPress={() => router.push(routes.editSnippet(workspace, snippet.id))} />
                <Button kind="danger" icon="delete" title="Delete" loading={deleting} onPress={() => void remove()} />
              </>
            ) : null}
          </ButtonRow>
          <Comments workspace={workspace} id={snippet.id} />
        </>
      )}
    </>
  );
}

function WatchButton({ workspace, id }: { workspace: string; id: string }) {
  const client = useClient();
  const cache = useQueryClient();
  const key = ['snippet', workspace, id, 'watch'];
  const watching = useApiQuery(key, (c, signal) => isWatching(c, workspace, id, signal));
  const [busy, setBusy] = useState(false);
  const toggle = async () => {
    setBusy(true);
    try {
      if (watching.data) await client.delete(`${snippetPath(workspace, id)}/watch`);
      else await client.put(`${snippetPath(workspace, id)}/watch`);
      cache.setQueryData(key, !watching.data);
      hapticSuccess();
    } catch (error) {
      showError("Couldn't update watching", error);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Button
      kind="secondary"
      title={watching.data ? 'Stop watching' : 'Watch'}
      loading={busy || watching.isFetching}
      disabled={watching.data === undefined}
      onPress={() => void toggle()}
    />
  );
}

function Comments({ workspace, id }: { workspace: string; id: string }) {
  const me = useSession().user.uuid;
  const client = useClient();
  const url = `${snippetPath(workspace, id)}/comments`;
  const comments = usePagedQuery<Comment>(['snippet', workspace, id, 'comments'], url, { pagelen: 100 });

  /** Rejections propagate so the composer keeps the draft. */
  const change = async (title: string, run: () => Promise<unknown>) => {
    try {
      await run();
      await comments.refetch();
    } catch (error) {
      showError(title, error);
      throw error;
    }
  };

  return (
    <View style={styles.comments}>
      <Text variant="heading" accessibilityRole="header">
        Comments
      </Text>
      {comments.isPending ? (
        <Loading />
      ) : comments.isError && !comments.items.length ? (
        <InlineError error={comments.error} onRetry={() => void comments.refetch()} />
      ) : (
        toThreads(comments.items).map((thread) => (
          <CommentThread
            key={thread[0].id}
            thread={thread}
            currentUserUuid={me}
            onReply={(parent, raw) => change("Couldn't reply", () => client.post(url, { content: { raw }, parent: { id: parent.id } }))}
            onEdit={(comment, raw) => change("Couldn't save the comment", () => client.put(`${url}/${comment.id}`, { content: { raw } }))}
            onDelete={async (comment) => {
              if (await confirm({ title: 'Delete this comment?', action: 'Delete', destructive: true }))
                await change("Couldn't delete the comment", () => client.delete(`${url}/${comment.id}`));
            }}
          />
        ))
      )}
      {comments.hasNextPage ? <Button kind="plain" title="Load more comments" loading={comments.isFetchingNextPage} onPress={() => void comments.fetchNextPage()} /> : null}
      <CommentComposer onSubmit={(raw) => change("Couldn't comment", () => client.post(url, { content: { raw } }))} />
    </View>
  );
}

export function SnippetFileScreen() {
  const { name, href } = useLocalSearchParams<Params & { name: string; href: string }>();
  const file = useSnippetFile(href);
  return (
    <>
      <Stack.Screen options={{ title: name }} />
      {file.data === undefined ? (
        <QueryScreen query={file}>{() => null}</QueryScreen>
      ) : isBinary(file.data) ? (
        <EmptyState icon="file" title="Can’t preview this file" message="It isn't text." />
      ) : (
        <CodeView code={file.data} path={name} />
      )}
    </>
  );
}

export function SnippetHistory() {
  const { workspace, id } = useLocalSearchParams<Params>();
  const revisions = usePagedQuery<SnippetRevision>(['snippet', workspace, id, 'commits'], path`/snippets/${workspace}/${id}/commits`);
  return (
    <>
      <Stack.Screen options={{ title: 'History' }} />
      <PagedList
        result={revisions}
        keyExtractor={(r) => r.hash}
        renderItem={(r) => (
          <Row
            leading="commit"
            title={fullDate(r.date)}
            subtitle={[r.author?.user?.display_name ?? r.author?.raw, shortHash(r.hash)].filter(Boolean).join(' · ')}
            href={routes.snippetRevision(workspace, id, r.hash)}
          />
        )}
        empty={{ icon: 'history', title: 'No history' }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  heading: { gap: space.sm },
  comments: { gap: space.md },
});
