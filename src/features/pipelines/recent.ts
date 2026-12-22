/** The latest runs across a workspace, for Home. */
import type { BitbucketClient, Page } from '@/api/client';
import { useApiQuery } from '@/api/hooks';
import { repoCoords, type Repository } from '@/api/models';
import type { RepoRef } from '@/lib/links';
import { isActive, RECENT, repoPath } from './api';
import { usePolling } from './polling';
import type { Pipeline } from './types';

export interface RecentPipelines {
  runs: { repo: RepoRef; pipeline: Pipeline }[];
  /** Repositories that couldn't be checked, when others could. */
  failed: number;
}

/** Bitbucket has no pipelines list across repositories, so this asks a few one by one. */
const REPOSITORIES = 5;

export async function fetchRecentPipelines(
  client: BitbucketClient,
  repositories: Pick<Repository, 'full_name'>[],
  limit: number,
  signal?: AbortSignal,
): Promise<RecentPipelines> {
  const results = await Promise.allSettled(
    repositories.map(async (repository) => {
      const repo = repoCoords(repository);
      const page = await client.get<Page<Pipeline>>(`${repoPath(repo)}/pipelines`, { query: { sort: '-created_on', pagelen: limit }, signal });
      return page.values.map((pipeline) => ({ repo, pipeline }));
    }),
  );
  const failures = results.filter((r) => r.status === 'rejected');
  if (failures.length && failures.length === results.length) throw failures[0].reason;
  return {
    runs: results
      .flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
      .sort((a, b) => b.pipeline.created_on.localeCompare(a.pipeline.created_on))
      .slice(0, limit),
    failed: failures.length,
  };
}

/** `repositories` are the workspace's, most recently updated first. */
export function useRecentPipelines(workspace: string, repositories: Repository[] | undefined, limit = 5) {
  const checked = repositories?.slice(0, REPOSITORIES);
  const query = useApiQuery(
    [RECENT, workspace, checked?.map((r) => r.full_name), limit],
    (client, signal) => fetchRecentPipelines(client, checked!, limit, signal),
    { enabled: !!checked },
  );
  const running = !!query.data?.runs.some(({ pipeline }) => isActive(pipeline));
  // One request per repository each time, so this refreshes far less often than a pipeline's own screen.
  usePolling(running && query.error?.kind !== 'rate-limited', () => query.refetch({ cancelRefetch: false }), 30_000);
  return query;
}
