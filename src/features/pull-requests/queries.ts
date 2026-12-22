import type { QueryClient } from '@tanstack/react-query';

import { path, type BitbucketClient, type Page } from '@/api/client';
import { ApiError } from '@/api/errors';
import { useApiQuery, usePagedQuery } from '@/api/hooks';
import type { Account, Branch, Comment, Commit, CommitStatus, DiffStat, PullRequest, PullRequestState } from '@/api/models';
import { and, quote } from '@/api/query-string';
import { useSession } from '@/auth/session-provider';
import { repoKey } from '@/features/repositories/api';
import { fetchPullRequestsToReview } from './to-review';
import type { ActivityEntry, FileConflict, MergeCheck, PullRequestRef, QueueEntry, Task } from './types';

/** Lists leave these out unless asked, and rows show verdicts. */
export const LIST_FIELDS = '+values.reviewers,+values.participants';
const DETAIL_FIELDS = '+destination.branch.merge_strategies,+destination.branch.default_merge_strategy';

export interface RepoCoords {
  workspace: string;
  repo: string;
}
export const repoPath = ({ workspace, repo }: RepoCoords) => path`/repositories/${workspace}/${repo}`;
export const pullRequestPath = (ref: PullRequestRef) => `${repoPath(ref)}/pullrequests/${ref.id}`;

export const keys = {
  /** Every list in a workspace: mine, to review, and each repository's. */
  lists: (workspace: string) => ['pull-requests', workspace] as const,
  toReview: (workspace: string) => ['pull-requests', workspace, '@to-review'] as const,
  mine: (workspace: string) => ['pull-requests', workspace, '@mine'] as const,
  repo: ({ workspace, repo }: RepoCoords) => ['pull-requests', workspace, repo] as const,
  detail: ({ workspace, repo, id }: PullRequestRef) => ['pull-request', workspace, repo, id] as const,
  part: (ref: PullRequestRef, part: string) => [...keys.detail(ref), part] as const,
};

/** The signed-in user's pull requests across a workspace. */
export function useMyPullRequests(workspace: string | undefined, state: PullRequestState = 'OPEN') {
  const { user } = useSession();
  return usePagedQuery<PullRequest>(
    keys.mine(workspace ?? ''),
    path`/workspaces/${workspace ?? ''}/pullrequests/${user.uuid}`,
    { state, sort: '-updated_on', pagelen: 25, fields: LIST_FIELDS },
    { enabled: !!workspace },
  );
}

/**
 * Open pull requests waiting for the signed-in user's review. Bitbucket has no endpoint for this,
 * so it asks the most recently updated repositories one by one: show `coverage(data)` beside it.
 */
export function usePullRequestsToReview(workspace: string | undefined) {
  const { user } = useSession();
  return useApiQuery(keys.toReview(workspace ?? ''), (client, signal) => fetchPullRequestsToReview(client, workspace!, user.uuid, signal), {
    enabled: !!workspace,
    staleTime: 5 * 60_000, // one refresh costs a request per repository
  });
}

export interface RepoFilters {
  state: PullRequestState;
  text: string;
  sort: string;
  author: Account | null;
  destination: string | null;
}
export function useRepoPullRequests(repo: RepoCoords, { state, text, sort, author, destination }: RepoFilters) {
  const words = text.trim();
  const byNumber = /^#?(\d+)$/.exec(words)?.[1];
  const q = and(
    words && (byNumber ? `(id = ${byNumber} OR title ~ ${quote(words)})` : `(title ~ ${quote(words)} OR source.branch.name ~ ${quote(words)})`),
    author && `author.uuid = ${quote(author.uuid)}`,
    destination && `destination.branch.name = ${quote(destination)}`,
  );
  return usePagedQuery<PullRequest>(keys.repo(repo), `${repoPath(repo)}/pullrequests`, { state, q, sort, pagelen: 25, fields: LIST_FIELDS });
}

export const fetchPullRequest = (client: BitbucketClient, ref: PullRequestRef, signal?: AbortSignal) =>
  client.get<PullRequest>(pullRequestPath(ref), { query: { fields: DETAIL_FIELDS }, signal });

export function usePullRequest(ref: PullRequestRef) {
  return useApiQuery<PullRequest>(keys.detail(ref), (client, signal) => fetchPullRequest(client, ref, signal), {
    // A queued pull request lands on its own.
    refetchInterval: (query) => (query.state.data?.queued ? 10_000 : false),
  });
}

const all = <T>(ref: PullRequestRef, part: string) => (client: BitbucketClient, signal: AbortSignal) =>
  client.getAll<T>(`${pullRequestPath(ref)}/${part}`, { query: { pagelen: 100 }, signal }, 2000);

export const useComments = (ref: PullRequestRef) => useApiQuery(keys.part(ref, 'comments'), all<Comment>(ref, 'comments'));
export const useTasks = (ref: PullRequestRef) => useApiQuery(keys.part(ref, 'tasks'), all<Task>(ref, 'tasks'));
/** `live` follows running builds. Lists leave it off: a request per row every 20 seconds would soon reach Bitbucket's hourly limit. */
export const useBuilds = (ref: PullRequestRef, { enabled = true, live = true } = {}) =>
  useApiQuery(keys.part(ref, 'statuses'), all<CommitStatus>(ref, 'statuses'), {
    enabled,
    staleTime: live ? 10_000 : 5 * 60_000,
    refetchInterval: (query) => (live && query.state.data?.some((s) => s.state === 'INPROGRESS') ? 20_000 : false),
  });

export const useActivity = (ref: PullRequestRef) => usePagedQuery<ActivityEntry>(keys.part(ref, 'activity'), `${pullRequestPath(ref)}/activity`, { pagelen: 50 });
export const usePullRequestCommits = (ref: PullRequestRef) => usePagedQuery<Commit>(keys.part(ref, 'commits'), `${pullRequestPath(ref)}/commits`, { pagelen: 50 });

/**
 * The pull request endpoints for these redirect, and iOS may drop the Authorization header when it
 * follows one. The pull request links straight to the destination, so go there instead.
 */
export function codeUrl(ref: PullRequestRef, pr: Pick<PullRequest, 'links'>, kind: 'diff' | 'diffstat' | 'conflicts'): string {
  const link = pr.links?.[kind === 'conflicts' ? 'diff' : kind];
  const url = link && !Array.isArray(link) ? link.href : undefined;
  if (!url) return `${pullRequestPath(ref)}/${kind}`;
  if (kind !== 'conflicts') return url;
  const spec = /^(https:\/\/[^/]+\/2\.0\/repositories\/[^/]+\/[^/]+)\/diff\/([^?]+)/.exec(url);
  return spec ? `${spec[1]}/file-conflicts/${spec[2]}` : `${pullRequestPath(ref)}/conflicts`;
}
/** Diffs change only when a branch moves, so they are cached per pair of commits. */
const revision = (pr: PullRequest) => `${pr.source.commit?.hash}..${pr.destination.commit?.hash}`;

export function useDiffStat(ref: PullRequestRef, pr: PullRequest | undefined) {
  return useApiQuery(
    [...keys.part(ref, 'diffstat'), pr && revision(pr)],
    (client, signal) => client.getAll<DiffStat>(codeUrl(ref, pr!, 'diffstat'), { query: { pagelen: 500 }, signal }, 5000),
    { enabled: !!pr },
  );
}
export function useDiff(ref: PullRequestRef, pr: PullRequest | undefined, options: { paths?: string[]; enabled: boolean }) {
  return useApiQuery(
    [...keys.part(ref, 'diff'), pr && revision(pr), options.paths],
    (client, signal) => client.getText(codeUrl(ref, pr!, 'diff'), { query: { path: options.paths }, signal }),
    { enabled: !!pr && options.enabled, staleTime: Infinity },
  );
}
export function useConflicts(ref: PullRequestRef, pr: PullRequest | undefined) {
  return useApiQuery(
    [...keys.part(ref, 'conflicts'), pr && revision(pr)],
    (client, signal) => client.getAll<FileConflict>(codeUrl(ref, pr!, 'conflicts'), { signal }),
    { enabled: !!pr },
  );
}

export function useMergeChecks(ref: PullRequestRef, enabled = true) {
  return useApiQuery(
    keys.part(ref, 'checks'),
    async (client, signal) => (await client.get<Page<MergeCheck>>(`${pullRequestPath(ref)}/mergeability/checks`, { signal })).values,
    { enabled, staleTime: 0 },
  );
}

const queuePath = (ref: PullRequestRef, uuid: string) => `${repoPath(ref)}${path`/merge-queues/${uuid}/queue/${ref.id}`}`;
/** Position in the merge queue, or null once it has left. */
export function useQueueEntry(ref: PullRequestRef, queueUuid: string | undefined) {
  return useApiQuery<QueueEntry | null>(
    [...keys.part(ref, 'queue'), queueUuid],
    (client, signal) =>
      client.get<QueueEntry>(queuePath(ref, queueUuid!), { signal }).catch((error: unknown) => {
        if (error instanceof ApiError && error.kind === 'not-found') return null;
        throw error;
      }),
    { enabled: !!queueUuid, refetchInterval: 10_000 },
  );
}
export const leaveQueue = (client: BitbucketClient, ref: PullRequestRef, queueUuid: string) => client.delete(queuePath(ref, queueUuid));

/** Members can't be searched by name on the server, so they are loaded once and filtered here. */
export function useMembers(workspace: string, enabled = true) {
  return useApiQuery(
    ['workspace-members', workspace, 'accounts'],
    async (client, signal) => {
      const members = await client.getAll<{ user: Account }>(
        path`/workspaces/${workspace}/members`,
        { query: { pagelen: 100, fields: 'next,values.user' }, signal },
        3000,
      );
      return members.map((m) => m.user).sort((a, b) => a.display_name.localeCompare(b.display_name));
    },
    { enabled, staleTime: 10 * 60_000 },
  );
}

export function useBranchSearch(repo: RepoCoords, text: string, enabled = true) {
  return usePagedQuery<Branch>(
    [...repoKey(repo), 'branch-picker'],
    `${repoPath(repo)}/refs/branches`,
    { q: text.trim() ? `name ~ ${quote(text.trim())}` : undefined, sort: '-target.date', pagelen: 50 },
    { enabled },
  );
}

/** What merging `source` into `destination` would bring in. Names with slashes only work as query params here. */
export function useBranchCommits(repo: RepoCoords, source: string | null, destination: string | null) {
  return useApiQuery<Page<Commit>>(
    ['pull-request-draft', repo.workspace, repo.repo, source, destination, 'commits'],
    (client, signal) => client.get(`${repoPath(repo)}/commits`, { query: { include: source, exclude: destination, pagelen: 50 }, signal }),
    { enabled: !!source && !!destination && source !== destination },
  );
}
const branchSpec = (source: string, destination: string) => `${encodeURIComponent(source)}..${encodeURIComponent(destination)}`;
export function useBranchDiffStat(repo: RepoCoords, source: string | null, destination: string | null) {
  return useApiQuery(
    ['pull-request-draft', repo.workspace, repo.repo, source, destination, 'diffstat'],
    (client, signal) =>
      client.getAll<DiffStat>(`${repoPath(repo)}/diffstat/${branchSpec(source!, destination!)}`, { query: { topic: true, pagelen: 500 }, signal }, 5000),
    { enabled: !!source && !!destination && source !== destination },
  );
}
export function useBranchDiff(repo: RepoCoords, source: string, destination: string) {
  return useApiQuery(['pull-request-draft', repo.workspace, repo.repo, source, destination, 'diff'], (client, signal) =>
    client.getText(`${repoPath(repo)}/diff/${branchSpec(source, destination)}`, { query: { topic: true }, signal }),
  );
}
export function useDefaultReviewers(repo: RepoCoords) {
  return useApiQuery(['default-reviewers', repo.workspace, repo.repo, 'effective'], async (client, signal) =>
    (await client.getAll<{ user: Account }>(`${repoPath(repo)}/effective-default-reviewers`, { query: { pagelen: 100 }, signal })).map((r) => r.user),
  );
}

/** Refreshes every list except "to review", which is expensive and is patched by callers. */
export function refreshLists(queryClient: QueryClient, workspace: string) {
  return queryClient.invalidateQueries({
    queryKey: keys.lists(workspace),
    predicate: ({ queryKey }) => queryKey[2] !== keys.toReview(workspace)[2],
  });
}

