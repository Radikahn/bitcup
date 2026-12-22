/**
 * Everything Home reads about pull requests and pipelines, kept in one file so it can be
 * swapped for the hooks those features own.
 *
 * Bitbucket has no workspace-wide endpoint for "waiting for my review" or "recent pipelines",
 * so both look only at the most recently updated repositories. A cold Home costs
 * 1 (repositories) + 1 (my pull requests) + REVIEW_REPOS + PIPELINE_REPOS requests.
 */
import { path, type BitbucketClient, type Page } from '@/api/client';
import { useApiQuery } from '@/api/hooks';
import type { PullRequest, Repository } from '@/api/models';
import { quote } from '@/api/query-string';
import { useSession } from '@/auth/session-provider';

export const REVIEW_REPOS = 5;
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

export async function fetchReviewRequests(client: BitbucketClient, repos: Repository[], me: string, signal?: AbortSignal) {
  const result = await acrossRepositories(repos.slice(0, REVIEW_REPOS), async (repo) => {
    const [workspace, slug] = repo.full_name.split('/');
    const page = await client.get<Page<PullRequest>>(path`/repositories/${workspace}/${slug}/pullrequests`, {
      query: { q: `state = "OPEN" AND reviewers.uuid = ${quote(me)}`, fields: '+values.participants', pagelen: 20 },
      signal,
    });
    return page.values;
  });
  // Waiting means you haven't given a verdict yet, and it isn't a draft.
  result.items = result.items
    .filter((pr) => !pr.draft && !pr.participants?.some((p) => p.user.uuid === me && p.state))
    .sort((a, b) => b.updated_on.localeCompare(a.updated_on));
  return result;
}

export function fetchMyPullRequests(client: BitbucketClient, workspace: string, me: string, signal?: AbortSignal) {
  return client
    .get<Page<PullRequest>>(path`/workspaces/${workspace}/pullrequests/${me}`, {
      query: { state: 'OPEN', sort: '-updated_on', fields: '+values.participants', pagelen: 10 },
      signal,
    })
    .then((page) => page.values);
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

export function useReviewRequests(workspace: string | undefined, repos: Repository[] | undefined) {
  const me = useSession().user.uuid;
  return useApiQuery(
    ['pull-requests', workspace, 'review-requests', repos?.map((r) => r.uuid)],
    (client, signal) => fetchReviewRequests(client, repos!, me, signal),
    { enabled: !!repos },
  );
}

export function useMyPullRequests(workspace: string | undefined) {
  const me = useSession().user.uuid;
  return useApiQuery(['pull-requests', workspace, 'mine-open'], (client, signal) => fetchMyPullRequests(client, workspace!, me, signal), {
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
