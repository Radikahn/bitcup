import type { PullRequest, Repository } from '@/api/models';
import { repoCoords } from '@/api/models';
import { timeAgo } from '@/lib/format';
import { links } from '@/lib/links';
import { Avatar, Pill, Row } from '@/ui';

export function RepositoryRow({ repo, title }: { repo: Repository; title?: React.ReactNode }) {
  return (
    <Row
      leading={repo.is_private ? 'lock' : 'repository'}
      title={title ?? repo.name}
      subtitle={[repo.project?.name, timeAgo(repo.updated_on)].filter(Boolean).join(' · ')}
      href={links.repo(repoCoords(repo))}
    />
  );
}

function verdict(pr: PullRequest) {
  if (pr.draft) return <Pill label="Draft" />;
  const reviews = pr.participants ?? [];
  if (reviews.some((p) => p.state === 'changes_requested')) return <Pill label="Changes requested" tone="warning" />;
  const approvals = reviews.filter((p) => p.approved).length;
  if (approvals) return <Pill label={approvals === 1 ? '1 approval' : `${approvals} approvals`} tone="success" icon="check" />;
  return <Pill label="Open" tone="info" />;
}

export function PullRequestRow({ pr, showAuthor }: { pr: PullRequest; showAuthor?: boolean }) {
  const repo = pr.destination.repository;
  return (
    <Row
      leading={showAuthor ? <Avatar account={pr.author} /> : 'pullRequest'}
      title={pr.title}
      subtitle={[repo?.name, showAuthor && (pr.author?.display_name ?? 'Former user'), timeAgo(pr.updated_on)].filter(Boolean).join(' · ')}
      trailing={verdict(pr)}
      href={repo ? links.pullRequest(repoCoords(repo), pr.id) : undefined}
    />
  );
}
