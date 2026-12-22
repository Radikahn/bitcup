import { useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Stack, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState, type ReactNode } from 'react';
import { Share, StyleSheet, View } from 'react-native';

import type { Comment, Link as ApiLink, PullRequest } from '@/api/models';
import { useSession } from '@/auth/session-provider';
import { fullDate, plural, timeAgo } from '@/lib/format';
import { links, pipelineFromUrl } from '@/lib/links';
import {
  Avatar,
  BuildStatusPill,
  Button,
  ButtonRow,
  confirm,
  ErrorState,
  InlineError,
  Loading,
  Pill,
  radius,
  Row,
  Screen,
  Section,
  sfSymbol,
  showError,
  space,
  Text,
  TextField,
  useColors,
} from '@/ui';
import { CommentComposer, Markdown, toThreads } from '@/ui/rich';
import { StatePill } from '../components/pull-request-row';
import { Sheet } from '../components/sheet';
import { TaskList } from '../components/task-list';
import { PullRequestThread } from '../components/threads';
import { findQueue } from '../merge';
import { useCommentActions, usePullRequestActions, useSetVerdict } from '../mutations';
import { keys, useBuilds, useComments, useDiffStat, useMergeChecks, usePullRequest, useQueueEntry } from '../queries';
import { draftKeyFor, screenHref, usePullRequestRoute } from '../route';
import type { PullRequestRef, ReviewVerdict } from '../types';

export function PullRequestDetail() {
  const ref = usePullRequestRoute();
  const queryClient = useQueryClient();
  const query = usePullRequest(ref);
  const pr = query.data;
  return (
    <>
      <Stack.Screen options={{ title: `#${ref.id}` }} />
      {pr ? <Menu pullRequest={ref} pr={pr} /> : null}
      <Screen onRefresh={() => queryClient.invalidateQueries({ queryKey: keys.detail(ref) })}>
        {pr ? <Body pullRequest={ref} pr={pr} /> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : <Loading />}
      </Screen>
    </>
  );
}

function Body({ pullRequest: ref, pr }: { pullRequest: PullRequestRef; pr: PullRequest }) {
  const open = pr.state === 'OPEN';
  return (
    <>
      <Header pr={pr} pullRequest={ref} />
      {open ? <Actions pullRequest={ref} pr={pr} /> : null}
      {open && pr.queued ? <QueueCard pullRequest={ref} /> : null}
      {pr.description ? (
        <Section title="Description">
          <View style={styles.padded}>
            <Markdown
              // Only the rendered copy names people who are mentioned but not involved.
              content={pr.rendered?.description ?? pr.description}
              people={[pr.author, ...(pr.reviewers ?? []), ...(pr.participants ?? []).map((p) => p.user)]}
              repo={{ workspace: ref.workspace, repo: ref.repo, ref: pr.source.commit?.hash }}
            />
          </View>
        </Section>
      ) : null}
      <Changes pullRequest={ref} pr={pr} />
      <Reviewers pr={pr} />
      <Builds pullRequest={ref} />
      <TaskList pullRequest={ref} />
      <Conversation pullRequest={ref} pr={pr} />
    </>
  );
}

function Header({ pr, pullRequest }: { pr: PullRequest; pullRequest: PullRequestRef }) {
  const fork = pr.source.repository?.full_name !== `${pullRequest.workspace}/${pullRequest.repo}`;
  // A deleted fork leaves the branch name but no repository.
  const source = fork ? `${pr.source.repository?.full_name ?? 'deleted repository'}:${pr.source.branch.name}` : pr.source.branch.name;
  return (
    <View style={styles.header}>
      <Text variant="title" accessibilityRole="header" selectable>
        {pr.title || 'Untitled'}
      </Text>
      <View style={styles.wrap}>
        <StatePill pr={pr} />
        <Text variant="caption" color="textMuted">
          {pr.author?.display_name ?? 'Former user'} opened this {timeAgo(pr.created_on)}
        </Text>
      </View>
      <View accessible accessibilityLabel={`From ${source} into ${pr.destination.branch.name}`} style={styles.wrap}>
        <Pill label={source} icon="branch" />
        <Text variant="caption" color="textMuted">
          into
        </Text>
        <Pill label={pr.destination.branch.name} icon="branch" />
      </View>
      {pr.state !== 'OPEN' ? <Closed pr={pr} /> : null}
    </View>
  );
}

function Closed({ pr }: { pr: PullRequest & { closed_on?: string | null } }) {
  const verb = { MERGED: 'Merged', DECLINED: 'Declined', SUPERSEDED: 'Superseded', OPEN: '' }[pr.state];
  return (
    <Text color="textMuted">
      {verb} by {pr.closed_by?.display_name ?? 'Former user'}
      {pr.closed_on ? ` on ${fullDate(pr.closed_on)}` : ''}
      {pr.reason ? `: “${pr.reason}”` : '.'}
    </Text>
  );
}

function Actions({ pullRequest, pr }: { pullRequest: PullRequestRef; pr: PullRequest }) {
  const router = useRouter();
  const { user } = useSession();
  const setVerdict = useSetVerdict(pullRequest);
  const { save } = usePullRequestActions(pullRequest);
  const [saving, setSaving] = useState(false);
  const verdict: ReviewVerdict | null = pr.participants?.find((p) => p.user?.uuid === user.uuid)?.state ?? null;
  const press = (to: ReviewVerdict) => {
    if (!setVerdict.isPending) setVerdict.mutate({ from: verdict, to: verdict === to ? null : to });
  };
  const isAuthor = pr.author?.uuid === user.uuid;
  // An empty row would still take up its gap.
  if (isAuthor && pr.queued) return null;
  return (
    <ButtonRow>
      {!isAuthor ? (
        <>
          <Button
            kind={verdict === 'approved' ? 'secondary' : 'primary'}
            icon={verdict === 'approved' ? 'approved' : 'approve'}
            title={verdict === 'approved' ? 'Approved' : 'Approve'}
            accessibilityHint={verdict === 'approved' ? 'Withdraws your approval' : undefined}
            onPress={() => press('approved')}
          />
          <Button
            kind="secondary"
            icon="requestChanges"
            title={verdict === 'changes_requested' ? 'Changes requested' : 'Request changes'}
            accessibilityHint={verdict === 'changes_requested' ? 'Withdraws your request' : undefined}
            onPress={() => press('changes_requested')}
          />
        </>
      ) : null}
      {pr.draft && isAuthor ? (
        <Button
          icon="check"
          title="Mark as ready"
          loading={saving}
          onPress={() => {
            setSaving(true);
            save({ draft: false })
              .catch((error: unknown) => showError("Couldn't mark this as ready", error))
              .finally(() => setSaving(false));
          }}
        />
      ) : null}
      {!pr.queued && !pr.draft ? <Button kind={isAuthor ? 'primary' : 'secondary'} icon="merge" title="Merge" onPress={() => router.push(screenHref(pullRequest, 'merge'))} /> : null}
    </ButtonRow>
  );
}

const QUEUE_STATUS: Record<string, string> = {
  QUEUED: 'Waiting for the pull requests ahead of it.',
  PROCESSING: 'Running checks.',
  AWAITING_MERGE: 'Checks passed. Waiting to merge.',
  MERGE_IN_PROGRESS: 'Merging now.',
  REMOVING: 'Being removed from the queue.',
};
function QueueCard({ pullRequest }: { pullRequest: PullRequestRef }) {
  const checks = useMergeChecks(pullRequest);
  const queue = findQueue(checks.data);
  const entry = useQueueEntry(pullRequest, queue?.uuid);
  const { leaveQueue } = usePullRequestActions(pullRequest);
  const [leaving, setLeaving] = useState(false);
  const leave = async () => {
    if (!queue || !(await confirm({ title: 'Remove from the merge queue?', message: "It won't be merged until someone adds it again.", action: 'Remove', destructive: true }))) return;
    setLeaving(true);
    await leaveQueue(queue.uuid).catch((error: unknown) => showError("Couldn't remove it from the queue", error));
    setLeaving(false);
  };
  const error = checks.error ?? entry.error;
  return (
    <Section title="Merge queue">
      {error ? <InlineError error={error} onRetry={() => void Promise.all([checks.refetch(), entry.refetch()])} /> : null}
      <Row
        leading="schedule"
        title={entry.data?.rank ? `Number ${entry.data.rank} in ${queue?.name ?? 'the queue'}` : `In ${queue?.name ?? 'the merge queue'}`}
        subtitle={QUEUE_STATUS[entry.data?.status ?? ''] ?? 'It will merge by itself when its turn comes.'}
      />
      <View style={styles.padded}>
        <Button kind="danger" title="Remove from queue" loading={leaving} disabled={!queue} onPress={() => void leave()} />
      </View>
    </Section>
  );
}

function Changes({ pullRequest, pr }: { pullRequest: PullRequestRef; pr: PullRequest }) {
  const stat = useDiffStat(pullRequest, pr);
  const checks = useMergeChecks(pullRequest, pr.state === 'OPEN' && !pr.draft);
  const conflicted = checks.data?.some((c) => c.type === 'git_mergeability_check' && c.reason === 'conflicts');
  const added = stat.data?.reduce((sum, f) => sum + f.lines_added, 0);
  const removed = stat.data?.reduce((sum, f) => sum + f.lines_removed, 0);
  return (
    <Section title="Changes">
      <Row
        leading="file"
        title="Files"
        subtitle={stat.data ? `${plural(stat.data.length, 'file')}, +${added} −${removed}` : stat.isError ? "Couldn't count the changes" : 'Counting changes'}
        href={links.pullRequestFiles(pullRequest, pullRequest.id)}
      />
      <Row leading="commit" title="Commits" href={screenHref(pullRequest, 'commits')} />
      <Row leading="history" title="Activity" subtitle={`Updated ${timeAgo(pr.updated_on)}`} href={screenHref(pullRequest, 'activity')} />
      {conflicted ? <Row leading="error" title="Conflicts" subtitle={`Resolve these before merging into ${pr.destination.branch.name}.`} href={screenHref(pullRequest, 'conflicts')} /> : null}
    </Section>
  );
}

/** Pills align themselves to the top of a row; a wrapper lets the row centre them. */
const Centred = ({ children }: { children: ReactNode }) => <View>{children}</View>;

function Reviewers({ pr }: { pr: PullRequest }) {
  // People who weren't asked but gave a verdict count too.
  const people = pr.participants?.filter((p) => p.role === 'REVIEWER' || p.state) ?? [];
  const missing = pr.reviewers?.filter((r) => !people.some((p) => p.user?.uuid === r.uuid)) ?? [];
  return (
    <Section title="Reviewers">
      {!people.length && !missing.length ? (
        <Text color="textMuted" style={styles.padded}>
          Nobody has been asked to review this.
        </Text>
      ) : null}
      {people.map((p, i) => (
        <Row
          key={p.user?.uuid ?? i}
          leading={<Avatar account={p.user} />}
          title={p.user?.display_name ?? 'Former user'}
          subtitle={p.role === 'REVIEWER' ? undefined : 'Not a reviewer'}
          trailing={
            p.state === 'approved' ? (
              <Centred>
                <Pill label="Approved" tone="success" icon="check" />
              </Centred>
            ) : p.state === 'changes_requested' ? (
              <Centred>
                <Pill label="Changes requested" tone="warning" />
              </Centred>
            ) : (
              'Waiting'
            )
          }
        />
      ))}
      {missing.map((r) => (
        <Row key={r.uuid} leading={<Avatar account={r} />} title={r.display_name} trailing="Waiting" />
      ))}
    </Section>
  );
}

function Builds({ pullRequest }: { pullRequest: PullRequestRef }) {
  const builds = useBuilds(pullRequest);
  if (builds.isSuccess && !builds.data.length) return null;
  return (
    <Section title="Builds">
      {builds.isPending ? <Loading /> : null}
      {builds.isError ? <InlineError error={builds.error} onRetry={() => void builds.refetch()} /> : null}
      {builds.data?.map((b) => (
        <Row
          key={`${b.key}${b.name}`}
          title={b.name || b.key}
          subtitle={b.description}
          trailing={
            <Centred>
              <BuildStatusPill state={b.state} />
            </Centred>
          }
          href={pipelineFromUrl(b.url)}
          onPress={
            pipelineFromUrl(b.url)
              ? undefined
              : () => void WebBrowser.openBrowserAsync(b.url).catch((error: unknown) => showError("Couldn't open the build", error))
          }
        />
      ))}
    </Section>
  );
}

const THREADS = 20;
function Conversation({ pullRequest, pr }: { pullRequest: PullRequestRef; pr: PullRequest }) {
  const colors = useColors();
  const comments = useComments(pullRequest);
  const { add } = useCommentActions(pullRequest);
  const [showAll, setShowAll] = useState(false);
  const threads = toThreads(comments.data ?? []);
  const shown = showAll ? threads : threads.slice(-THREADS);
  return (
    <View style={styles.conversation}>
      <Text variant="heading" accessibilityRole="header">
        Conversation
      </Text>
      {comments.isPending ? <Loading /> : null}
      {comments.isError ? <InlineError error={comments.error} onRetry={() => void comments.refetch()} /> : null}
      {shown.length < threads.length ? <Button kind="plain" title={`Show ${plural(threads.length - shown.length, 'earlier thread')}`} onPress={() => setShowAll(true)} /> : null}
      {shown.map((thread) => (
        <View key={thread[0].id} style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {thread[0].inline ? <Where root={thread[0]} pullRequest={pullRequest} /> : null}
          <View style={styles.padded}>
            <PullRequestThread pullRequest={pullRequest} thread={thread} revision={pr.source.commit?.hash} />
          </View>
        </View>
      ))}
      <CommentComposer draftKey={draftKeyFor(pullRequest)} suggestion={null} repo={{ ...pullRequest, ref: pr.source.commit?.hash }} onSubmit={(markdown) => add(markdown)} />
    </View>
  );
}
function Where({ root, pullRequest }: { root: Comment; pullRequest: PullRequestRef }) {
  const { path, from, to, outdated } = root.inline!;
  const line = to ?? from;
  return <Row leading="file" title={path} subtitle={line ? `${outdated ? 'Earlier version of line' : 'Line'} ${line}` : 'Whole file'} href={links.pullRequestFiles(pullRequest, pullRequest.id, path)} />;
}

function Menu({ pullRequest, pr }: { pullRequest: PullRequestRef; pr: PullRequest }) {
  const router = useRouter();
  const { save, decline } = usePullRequestActions(pullRequest);
  const [declining, setDeclining] = useState(false);
  // Kept here so that swiping the sheet away doesn't lose it.
  const [reason, setReason] = useState('');
  const url = (pr.links?.html as ApiLink | undefined)?.href;
  const open = pr.state === 'OPEN' && !pr.queued;
  const setDraft = (draft: boolean) => save({ draft }).catch((error: unknown) => showError(draft ? "Couldn't change this to a draft" : "Couldn't mark this as ready", error));
  return (
    <>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon={sfSymbol('more')} accessibilityLabel="More actions">
          {open ? (
            <Stack.Toolbar.MenuAction icon={sfSymbol('edit')} onPress={() => router.push(screenHref(pullRequest, 'edit'))}>
              Edit
            </Stack.Toolbar.MenuAction>
          ) : null}
          {open ? (
            <Stack.Toolbar.MenuAction icon={sfSymbol(pr.draft ? 'check' : 'pause')} onPress={() => void setDraft(!pr.draft)}>
              {pr.draft ? 'Mark as ready' : 'Change to draft'}
            </Stack.Toolbar.MenuAction>
          ) : null}
          {url ? (
            <Stack.Toolbar.MenuAction icon={sfSymbol('share')} onPress={() => void Share.share({ url, message: url })}>
              Share
            </Stack.Toolbar.MenuAction>
          ) : null}
          {url ? (
            <Stack.Toolbar.MenuAction icon={sfSymbol('external')} onPress={() => void WebBrowser.openBrowserAsync(url)}>
              Open in Bitbucket
            </Stack.Toolbar.MenuAction>
          ) : null}
          <Stack.Toolbar.MenuAction icon={sfSymbol('copy')} onPress={() => void Clipboard.setStringAsync(pr.source.branch.name)}>
            Copy branch name
          </Stack.Toolbar.MenuAction>
          {open ? (
            <Stack.Toolbar.MenuAction icon={sfSymbol('close')} destructive onPress={() => setDeclining(true)}>
              Decline
            </Stack.Toolbar.MenuAction>
          ) : null}
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <Sheet visible={declining} title="Decline pull request" onClose={() => setDeclining(false)}>
        <DeclineForm reason={reason} onChange={setReason} onDecline={decline} onDone={() => setDeclining(false)} />
      </Sheet>
    </>
  );
}

interface DeclineFormProps {
  reason: string;
  onChange: (reason: string) => void;
  onDecline: (reason: string) => Promise<void>;
  onDone: () => void;
}
function DeclineForm({ reason, onChange, onDecline, onDone }: DeclineFormProps) {
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!(await confirm({ title: 'Decline this pull request?', message: "It can't be reopened. The branch is kept, so you can open a new one.", action: 'Decline', destructive: true }))) return;
    setBusy(true);
    try {
      await onDecline(reason.trim());
      onDone();
    } catch (error) {
      setBusy(false);
      showError("Couldn't decline", error);
    }
  };
  return (
    <View style={styles.form}>
      <TextField label="Reason (optional)" hint="Everyone on the pull request can see this." value={reason} onChangeText={onChange} multiline autoFocus />
      <Button kind="danger" title="Decline" loading={busy} onPress={() => void submit()} />
    </View>
  );
}

const styles = StyleSheet.create({
  header: { gap: space.md },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  padded: { padding: space.lg },
  conversation: { gap: space.md },
  card: { borderRadius: radius.lg, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  form: { padding: space.lg, gap: space.lg },
});
