import { StyleSheet, View } from 'react-native';

import { repoCoords, type PullRequest } from '@/api/models';
import { plural, timeAgo } from '@/lib/format';
import { links } from '@/lib/links';
import { BuildStatusPill, Icon, overallBuildState, Pill, Row, space, Text, type IconName, type Tone } from '@/ui';
import { useBuilds } from '../queries';

const LOOKS: Record<PullRequest['state'], { label: string; tone: Tone; icon: IconName }> = {
  OPEN: { label: 'Open', tone: 'info', icon: 'pullRequest' },
  MERGED: { label: 'Merged', tone: 'success', icon: 'merge' },
  DECLINED: { label: 'Declined', tone: 'danger', icon: 'declined' },
  SUPERSEDED: { label: 'Superseded', tone: 'neutral', icon: 'pullRequest' },
};
export function StatePill({ pr }: { pr: Pick<PullRequest, 'state' | 'draft' | 'queued'> }) {
  if (pr.state === 'OPEN' && pr.queued) return <Pill label="In merge queue" tone="accent" icon="schedule" />;
  if (pr.state === 'OPEN' && pr.draft) return <Pill label="Draft" icon="edit" />;
  return <Pill {...LOOKS[pr.state]} />;
}

export const countVerdicts = (pr: Pick<PullRequest, 'participants'>) => ({
  approvals: pr.participants?.filter((p) => p.approved).length ?? 0,
  changesRequested: pr.participants?.filter((p) => p.state === 'changes_requested').length ?? 0,
});

function Count({ icon, value, label }: { icon: IconName; value: number; label: string }) {
  if (!value) return null;
  return (
    <View accessible accessibilityLabel={label} style={styles.count}>
      <Icon name={icon} size={13} />
      <Text variant="caption" color="textMuted">
        {value}
      </Text>
    </View>
  );
}

/** One pull request in any list. `showRepo` for lists that span repositories. */
export function PullRequestRow({ pr, showRepo }: { pr: PullRequest; showRepo?: boolean }) {
  // The destination always exists; only a fork, as the source, can have been deleted.
  const { workspace, repo } = repoCoords(pr.destination.repository!);
  const open = pr.state === 'OPEN';
  const builds = useBuilds({ workspace, repo, id: pr.id }, { enabled: open, live: false });
  const build = overallBuildState(builds.data ?? []);
  const { approvals, changesRequested } = countVerdicts(pr);
  const author = pr.author?.display_name ?? 'Former user';
  return (
    <Row
      href={links.pullRequest({ workspace, repo }, pr.id)}
      title={pr.title || 'Untitled'}
      subtitle={`${showRepo ? `${repo} ` : ''}#${pr.id} · ${author} · ${timeAgo(pr.updated_on)}`}>
      <View style={styles.meta}>
        {!open || pr.draft || pr.queued ? <StatePill pr={pr} /> : null}
        {build ? <BuildStatusPill state={build} /> : null}
        {changesRequested ? <Pill label="Changes requested" tone="warning" /> : null}
        <Count icon="approve" value={approvals} label={plural(approvals, 'approval')} />
        <Count icon="comment" value={pr.comment_count} label={plural(pr.comment_count, 'comment')} />
        <Count icon="task" value={pr.task_count} label={plural(pr.task_count, 'open task')} />
      </View>
    </Row>
  );
}

const styles = StyleSheet.create({
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm, paddingTop: space.xs },
  count: { flexDirection: 'row', alignItems: 'center', gap: 3 },
});
