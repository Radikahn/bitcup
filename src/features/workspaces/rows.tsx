import type { Repository } from '@/api/models';
import { repoCoords } from '@/api/models';
import { timeAgo } from '@/lib/format';
import { links } from '@/lib/links';
import { Row } from '@/ui';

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
