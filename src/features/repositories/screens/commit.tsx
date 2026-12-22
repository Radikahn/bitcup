import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useApiQuery } from '@/api/hooks';
import type { Comment, Commit, CommitStatus, DiffStat, PullRequest } from '@/api/models';
import { useClient, useSession } from '@/auth/session-provider';
import { firstLine, fullDate, plural, shortHash } from '@/lib/format';
import { links, pipelineFromUrl, type RepoRef } from '@/lib/links';
import {
  Avatar,
  BuildStatusPill,
  Button,
  ButtonRow,
  ErrorState,
  InlineError,
  Loading,
  Row,
  Screen,
  Section,
  showError,
  space,
  Text,
  useColors,
} from '@/ui';
import { CommentComposer, CommentThread, DiffView, toThreads, type DiffAnchor } from '@/ui/rich';
import { repoKey, repoPath } from '../api';
import { authorName } from '../components/commit-row';
import { CopyRow } from '../components/copy-row';
import { DiffFiles, isLargeDiff } from '../components/diff-files';
import { Sheet } from '../components/sheet';
import { useCopy, useInvalidateRepository, useRepoRoute } from '../hooks';

export function CommitScreen() {
  const { id, params } = useRepoRoute<'hash' | 'path'>();
  const commit = useApiQuery([...repoKey(id), 'commit', params.hash], (client, signal) =>
    client.get<Commit>(`${repoPath(id)}/commit/${encodeURIComponent(params.hash!)}`, { signal }),
  );
  return (
    <>
      <Stack.Screen options={{ title: params.path ? 'Changes' : `Commit ${shortHash(params.hash ?? '')}` }} />
      {commit.data ? (
        <CommitDetail id={id} commit={commit.data} file={params.path} />
      ) : (
        <Screen>{commit.error ? <ErrorState error={commit.error} onRetry={() => void commit.refetch()} /> : <Loading />}</Screen>
      )}
    </>
  );
}

/** Reading, writing and deleting comments on one commit. */
function useCommitComments(id: RepoRef, hash: string) {
  const client = useClient();
  const queryClient = useQueryClient();
  const key = [...repoKey(id), 'commit', hash, 'comments'];
  const path = `${repoPath(id)}/commit/${hash}/comments`;
  const query = useApiQuery(key, (c, signal) => c.getAll<Comment>(path, { query: { pagelen: 100 }, signal }));
  const changed = () => queryClient.invalidateQueries({ queryKey: key });
  return {
    query,
    add: async (raw: string, extra: { parent?: { id: number }; inline?: DiffAnchor } = {}) => {
      await client.post(path, { content: { raw }, ...extra });
      await changed();
    },
    edit: async (comment: Comment, raw: string) => {
      await client.put(`${path}/${comment.id}`, { content: { raw } });
      await changed();
    },
    remove: async (comment: Comment) => {
      await client.delete(`${path}/${comment.id}`);
      await changed();
    },
  };
}

function CommitDetail({ id, commit, file }: { id: RepoRef; commit: Commit; file?: string }) {
  const hash = commit.hash;
  const me = useSession().user.uuid;
  const invalidate = useInvalidateRepository(id);
  const comments = useCommitComments(id, hash);
  const [anchor, setAnchor] = useState<DiffAnchor | null>(null);
  const [loadAnyway, setLoadAnyway] = useState(false);

  const diffstat = useApiQuery([...repoKey(id), 'commit', hash, 'diffstat'], (client, signal) =>
    client.getAll<DiffStat>(`${repoPath(id)}/diffstat/${hash}`, { query: { pagelen: 500 }, signal }, 2000),
  );
  // Asked for by its new name alone, a renamed file comes back as a new one.
  const renamed = file && diffstat.data?.find((f) => f.status === 'renamed' && f.new?.path === file);
  const names = file ? [file, ...(renamed && renamed.old ? [renamed.old.path] : [])] : undefined;
  const large = !file && !!diffstat.data && isLargeDiff(diffstat.data);
  const diff = useApiQuery(
    [...repoKey(id), 'commit', hash, 'diff', names],
    (client, signal) => client.getText(`${repoPath(id)}/diff/${hash}`, { query: { path: names }, signal }),
    { enabled: file ? !diffstat.isPending : loadAnyway || (!!diffstat.data && !large) },
  );

  const all = toThreads(comments.query.data ?? []);
  const inline = all.filter((t) => t[0].inline && (!names || names.includes(t[0].inline.path)));
  const general = all.filter((t) => !t[0].inline);
  const repo = { ...id, ref: hash };
  const draftKey = `commit-${id.workspace}/${id.repo}-${hash}`;
  const thread = (t: Comment[]) => (
    <CommentThread
      key={t[0].id}
      thread={t}
      currentUserUuid={me}
      repo={repo}
      onReply={(parent, markdown) => comments.add(markdown, { parent: { id: parent.id } })}
      onEdit={comments.edit}
      onDelete={comments.remove}
    />
  );

  const header = (
    <View style={styles.header}>
      {file ? (
        <>
          <Text variant="mono">{file}</Text>
          <ButtonRow>
            <Button kind="secondary" title="View file" icon="file" onPress={() => router.push(links.file(id, file, hash))} />
          </ButtonRow>
        </>
      ) : (
        <>
          <Summary id={id} commit={commit} />
          <Approvals id={id} commit={commit} />
          <Builds id={id} hash={hash} />
          <PullRequests id={id} hash={hash} />
          {diffstat.data ? <DiffFiles repo={id} hash={hash} files={diffstat.data} /> : null}
          {diffstat.error ? <InlineError error={diffstat.error} onRetry={() => void diffstat.refetch()} /> : null}
          <View style={styles.comments}>
            <Text variant="heading" accessibilityRole="header">
              Comments
            </Text>
            {comments.query.error ? <InlineError error={comments.query.error} onRetry={() => void comments.query.refetch()} /> : null}
            {comments.query.isPending ? <Loading /> : general.map(thread)}
            <CommentComposer placeholder="Comment on this commit" draftKey={draftKey} suggestion={null} repo={repo} onSubmit={(markdown) => comments.add(markdown)} />
          </View>
        </>
      )}
      {large && !loadAnyway ? (
        <View style={styles.comments}>
          <Text color="textMuted">This diff is large. Open one file above, or load it all.</Text>
          <Button kind="secondary" title="Load full diff" onPress={() => setLoadAnyway(true)} />
        </View>
      ) : diff.error ? (
        <InlineError error={diff.error} onRetry={() => void diff.refetch()} />
      ) : diff.data === undefined && !diffstat.error ? (
        <Loading label="Loading diff" />
      ) : null}
    </View>
  );

  return (
    <>
      <DiffView
        diff={diff.data}
        header={header}
        comments={inline.flat()}
        renderThread={thread}
        onPressLine={setAnchor}
        onRefresh={invalidate}
      />
      <Sheet visible={!!anchor} title="Comment on line" onClose={() => setAnchor(null)}>
        {anchor ? (
          <Screen>
            <Text variant="mono" color="textMuted">
              {anchor.path}:{anchor.to ?? anchor.from}
            </Text>
            <CommentComposer
              autoFocus
              draftKey={`${draftKey}-${anchor.path}:${anchor.from ?? ''}:${anchor.to ?? ''}`}
              repo={repo}
              onSubmit={async (markdown) => {
                await comments.add(markdown, { inline: anchor });
                setAnchor(null);
              }}
              onCancel={() => setAnchor(null)}
            />
          </Screen>
        ) : null}
      </Sheet>
    </>
  );
}

function Summary({ id, commit }: { id: RepoRef; commit: Commit }) {
  const { copied, copy } = useCopy();
  const name = authorName(commit);
  const title = firstLine(commit.message);
  const body = commit.message.slice(title.length).trim();
  return (
    <>
      <View style={styles.summary}>
        <Text variant="heading" accessibilityRole="header" selectable>
          {title}
        </Text>
        {body ? <Text selectable>{body}</Text> : null}
        <View style={styles.author}>
          <Avatar account={commit.author.user ?? { display_name: name }} size={28} />
          <View style={styles.flex}>
            <Text variant="label">{name}</Text>
            <Text variant="caption" color="textMuted">
              {fullDate(commit.date)}
            </Text>
          </View>
        </View>
      </View>
      <Section>
        <CopyRow title="Commit hash" text={commit.hash} copied={copied === 'hash'} onCopy={() => void copy('hash', commit.hash)} />
        {(commit.parents ?? []).map((parent) => (
          <Row
            key={parent.hash}
            title={`Parent ${shortHash(parent.hash)}`}
            leading="commit"
            onPress={() => router.push(links.commit(id, parent.hash))}
          />
        ))}
        <Row title="Browse files at this commit" leading="code" onPress={() => router.push(links.source(id, commit.hash))} />
        <Row
          title="Create branch from here"
          leading="branch"
          onPress={() => router.push({ pathname: '/repo/[workspace]/[repo]/branches', params: { ...id, from: commit.hash } })}
        />
        <Row
          title="Create tag here"
          leading="tag"
          onPress={() => router.push({ pathname: '/repo/[workspace]/[repo]/tags', params: { ...id, from: commit.hash } })}
        />
      </Section>
    </>
  );
}

function Approvals({ id, commit }: { id: RepoRef; commit: Commit }) {
  const client = useClient();
  const queryClient = useQueryClient();
  const me = useSession().user.uuid;
  const approvers = (commit.participants ?? []).filter((p) => p.approved);
  const approved = approvers.some((p) => p.user.uuid === me);
  const url = `${repoPath(id)}/commit/${commit.hash}/approve`;
  const toggle = useMutation({
    mutationFn: async () => {
      if (approved) await client.delete(url);
      else await client.post(url);
    },
    onError: (error) => showError(approved ? "Couldn't remove your approval" : "Couldn't approve", error),
    onSettled: () => queryClient.invalidateQueries({ queryKey: [...repoKey(id), 'commit'] }),
  });
  return (
    <View style={styles.comments}>
      {approvers.length ? (
        <Text color="textMuted">Approved by {approvers.map((p) => (p.user.uuid === me ? 'you' : p.user.display_name)).join(', ')}</Text>
      ) : null}
      <Button
        kind={approved ? 'secondary' : 'primary'}
        icon={approved ? 'approved' : 'approve'}
        title={approved ? 'Remove approval' : 'Approve'}
        loading={toggle.isPending}
        onPress={() => toggle.mutate()}
      />
    </View>
  );
}

function Builds({ id, hash }: { id: RepoRef; hash: string }) {
  const statuses = useApiQuery([...repoKey(id), 'statuses', hash], (client, signal) =>
    client.getAll<CommitStatus>(`${repoPath(id)}/commit/${hash}/statuses`, { query: { pagelen: 100 }, signal }),
  );
  if (statuses.error) return <InlineError error={statuses.error} onRetry={() => void statuses.refetch()} />;
  if (!statuses.data?.length) return null;
  return (
    <Section title={plural(statuses.data.length, 'build')}>
      {statuses.data.map((status) => (
        <Row
          key={status.key}
          title={status.name || status.key}
          subtitle={status.description}
          trailing={<BuildStatusPill state={status.state} />}
          href={pipelineFromUrl(status.url)}
          onPress={
            !pipelineFromUrl(status.url) && /^https?:\/\//.test(status.url)
              ? () => void WebBrowser.openBrowserAsync(status.url).catch((e) => showError("Couldn't open the build", e))
              : undefined
          }
        />
      ))}
    </Section>
  );
}

function PullRequests({ id, hash }: { id: RepoRef; hash: string }) {
  const colors = useColors();
  const pullRequests = useApiQuery([...repoKey(id), 'commit', hash, 'pull-requests'], async (client, signal) => {
    try {
      // 202 means Bitbucket is still building its index of commits.
      const query = { fields: '+values.state' }; // left out unless asked for
      const response = await client.send('GET', `${repoPath(id)}/commit/${hash}/pullrequests`, undefined, { query, signal });
      const page = JSON.parse(await response.text()) as { values?: Pick<PullRequest, 'id' | 'title' | 'state'>[] };
      return { indexing: response.status === 202, values: page.values ?? [] };
    } catch {
      // Needs the commit links feature and the pull request scope; without them there is nothing to show.
      return null;
    }
  });
  const data = pullRequests.data;
  if (!data || (!data.values.length && !data.indexing)) return null;
  return (
    <Section title="Pull requests" footer={data.indexing ? 'Bitbucket is still indexing. Pull to refresh in a moment.' : undefined}>
      {data.values.map((pr) => (
        <Row key={pr.id} title={pr.title} subtitle={`#${pr.id} · ${pr.state.toLowerCase()}`} leading="pullRequest" href={links.pullRequest(id, pr.id)} />
      ))}
      {data.indexing && !data.values.length ? (
        <Text color="textMuted" style={[styles.summary, { backgroundColor: colors.surface }]}>
          Not ready yet
        </Text>
      ) : null}
    </Section>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { padding: space.lg, gap: space.xl },
  summary: { gap: space.sm },
  author: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  comments: { gap: space.md },
});
