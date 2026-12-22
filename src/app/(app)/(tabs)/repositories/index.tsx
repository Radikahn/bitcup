import { usePagedQuery } from '@/api/hooks';
import { repoCoords, type Repository } from '@/api/models';
import { timeAgo } from '@/lib/format';
import { links } from '@/lib/links';
import { PagedList, Row } from '@/ui';
import { useCurrentWorkspace, WorkspaceMenu } from '@/workspace/current-workspace';

export default function Repositories() {
  const { workspace } = useCurrentWorkspace();
  const repos = usePagedQuery<Repository>(
    ['repositories', workspace],
    `/repositories/${workspace}`,
    { sort: '-updated_on' },
    { enabled: !!workspace },
  );
  return (
    <>
      <WorkspaceMenu />
      <PagedList
        result={repos}
        keyExtractor={(r) => r.uuid}
        empty={{ title: 'No repositories', icon: 'repository' }}
        renderItem={(r) => (
          <Row title={r.name} subtitle={r.description} leading="repository" trailing={timeAgo(r.updated_on)} href={links.repo(repoCoords(r))} />
        )}
      />
    </>
  );
}
