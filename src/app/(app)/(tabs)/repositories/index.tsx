import type { Repository } from '@/api/models';
import { repoCoords } from '@/api/models';
import { usePagedQuery } from '@/api/hooks';
import { timeAgo } from '@/lib/format';
import { links } from '@/lib/links';
import { PagedList, Row } from '@/ui';

export default function Repositories() {
  const repos = usePagedQuery<Repository>(['repositories', 'northwind'], '/repositories/northwind', { sort: '-updated_on' });
  return (
    <PagedList
      result={repos}
      keyExtractor={(r) => r.uuid}
      empty={{ title: 'No repositories', icon: 'repository' }}
      renderItem={(r) => <Row title={r.name} subtitle={r.description} leading="repository" trailing={timeAgo(r.updated_on)} href={links.repo(repoCoords(r))} />}
    />
  );
}
