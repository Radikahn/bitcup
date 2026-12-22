/** The latest runs across a workspace's most recently updated repositories, for Home. */
import { path, type Page } from '@/api/client';
import { useApiQuery } from '@/api/hooks';
import { repoCoords, type Repository } from '@/api/models';
import type { RepoRef } from '@/lib/links';
import { isActive, repoPath } from './api';
import { usePolling } from './polling';
import type { Pipeline } from './types';

export interface RecentPipeline {
  repo: RepoRef;
  pipeline: Pipeline;
}

/** Bitbucket has no pipelines list across repositories, so this asks a few one by one. */
const REPOSITORIES = 6;

export function useRecentPipelines(workspace: string | undefined, limit = 5) {
  const query = useApiQuery(
    ['recent-pipelines', workspace, limit],
    async (client, signal): Promise<RecentPipeline[]> => {
      const repos = await client.get<Page<Repository>>(path`/repositories/${workspace!}`, {
        query: { sort: '-updated_on', pagelen: REPOSITORIES, fields: 'values.full_name' },
        signal,
      });
      const results = await Promise.allSettled(
        repos.values.map(async (repository) => {
          const repo = repoCoords(repository);
          const runs = await client.get<Page<Pipeline>>(`${repoPath(repo)}/pipelines`, {
            query: { sort: '-created_on', pagelen: limit },
            signal,
          });
          return runs.values.map((pipeline) => ({ repo, pipeline }));
        }),
      );
      // One repository you can't read shouldn't hide the others.
      const loaded = results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
      const [first] = results;
      if (first?.status === 'rejected' && results.every((r) => r.status === 'rejected')) throw first.reason;
      return loaded.sort((a, b) => b.pipeline.created_on.localeCompare(a.pipeline.created_on)).slice(0, limit);
    },
    { enabled: !!workspace },
  );
  const running = !!query.data?.some(({ pipeline }) => isActive(pipeline));
  usePolling(running && query.error?.kind !== 'rate-limited', () => query.refetch({ cancelRefetch: false }), 10_000);
  return query;
}
