/**
 * What Home reads about repositories and pipelines, kept in one file so it can be swapped for the hooks
 * those features own.
 *
 * Bitbucket has no workspace-wide endpoint for "recent pipelines", so this looks only at the most
 * recently updated repositories.
 */
import { path, type BitbucketClient, type Page } from '@/api/client';
import { useApiQuery } from '@/api/hooks';
import type { Repository } from '@/api/models';

export const PIPELINE_REPOS = 3;

export interface HomePipeline {
  uuid: string;
  build_number: number;
  created_on: string;
  state: { name: string; result?: { name: string }; stage?: { name: string } };
  target?: { ref_name?: string };
  repository: Pick<Repository, 'full_name' | 'name'>;
}

export interface Combined<T> {
  items: T[];
  /** Repositories that couldn't be checked, when others could. */
  failed: number;
}

export function fetchRecentRepositories(client: BitbucketClient, workspace: string, signal?: AbortSignal) {
  return client
    .get<Page<Repository>>(path`/repositories/${workspace}`, { query: { sort: '-updated_on', pagelen: 8 }, signal })
    .then((page) => page.values);
}

async function acrossRepositories<T>(repos: Repository[], load: (repo: Repository) => Promise<T[]>): Promise<Combined<T>> {
  const results = await Promise.allSettled(repos.map(load));
  const failures = results.filter((r) => r.status === 'rejected');
  if (failures.length && failures.length === results.length) throw failures[0].reason;
  return { items: results.flatMap((r) => (r.status === 'fulfilled' ? r.value : [])), failed: failures.length };
}

export async function fetchRecentPipelines(client: BitbucketClient, repos: Repository[], signal?: AbortSignal) {
  const result = await acrossRepositories(repos.slice(0, PIPELINE_REPOS), async (repo) => {
    const [workspace, slug] = repo.full_name.split('/');
    const page = await client.get<Page<HomePipeline>>(path`/repositories/${workspace}/${slug}/pipelines`, {
      query: { sort: '-created_on', pagelen: 3 },
      signal,
    });
    return page.values.map((p) => ({ ...p, repository: { full_name: repo.full_name, name: repo.name } }));
  });
  result.items = result.items.sort((a, b) => b.created_on.localeCompare(a.created_on)).slice(0, 5);
  return result;
}

export function useRecentRepositories(workspace: string | undefined) {
  return useApiQuery(['repositories', workspace, 'recent'], (client, signal) => fetchRecentRepositories(client, workspace!, signal), {
    enabled: !!workspace,
  });
}

export function useRecentPipelines(workspace: string | undefined, repos: Repository[] | undefined) {
  return useApiQuery(
    ['pipelines', workspace, 'recent', repos?.map((r) => r.uuid)],
    (client, signal) => fetchRecentPipelines(client, repos!, signal),
    { enabled: !!repos },
  );
}
