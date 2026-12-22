import { path, type BitbucketClient, type Page } from '@/api/client';
import { ApiError } from '@/api/errors';
import type { PullRequest, Repository } from '@/api/models';
import { quote } from '@/api/query-string';
import { plural } from '@/lib/format';

const REPOSITORIES = 30;
const AT_ONCE = 4;

export interface ReviewQueue {
  pullRequests: PullRequest[];
  checked: number;
  /** The workspace has more repositories than were checked. */
  more: boolean;
  /** Repositories that couldn't be read. */
  failed: number;
}

/** Runs `work` over `items`, at most `limit` at a time, keeping order. */
export async function mapLimited<T, R>(items: T[], limit: number, work: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** Ready, open, and the reader hasn't given a verdict yet. */
export function isWaitingFor(pr: PullRequest, userUuid: string): boolean {
  if (pr.state !== 'OPEN' || pr.draft || pr.queued) return false;
  return !pr.participants?.some((p) => p.user?.uuid === userUuid && p.state);
}

export async function fetchPullRequestsToReview(client: BitbucketClient, workspace: string, userUuid: string, signal?: AbortSignal): Promise<ReviewQueue> {
  const repos = await client.get<Page<Pick<Repository, 'full_name'>>>(path`/repositories/${workspace}`, {
    query: { sort: '-updated_on', pagelen: REPOSITORIES, fields: 'next,values.full_name' },
    signal,
  });
  let firstError: unknown;
  let failed = 0;
  const found = await mapLimited(repos.values, AT_ONCE, async ({ full_name }) => {
    try {
      const [owner, slug] = full_name.split('/');
      return await client.getAll<PullRequest>(path`/repositories/${owner}/${slug}/pullrequests`, {
        query: { state: 'OPEN', q: `reviewers.uuid = ${quote(userUuid)}`, pagelen: 50, fields: '+values.reviewers,+values.participants' },
        signal,
      });
    } catch (error) {
      // One unreadable repository shouldn't hide the rest, but being cut off must be visible.
      if (signal?.aborted || (error instanceof ApiError && ['rate-limited', 'unauthorized', 'network'].includes(error.kind))) throw error;
      firstError ??= error;
      failed++;
      return [];
    }
  });
  if (failed && failed === repos.values.length) throw firstError;
  return {
    pullRequests: found
      .flat()
      .filter((pr) => isWaitingFor(pr, userUuid))
      .sort((a, b) => Date.parse(b.updated_on) - Date.parse(a.updated_on)),
    checked: repos.values.length - failed,
    more: !!repos.next,
    failed,
  };
}

/** Says plainly which repositories the list covers. */
export function coverage({ checked, more, failed }: ReviewQueue): string {
  const base = more
    ? `Covers the ${checked} most recently updated repositories in this workspace.`
    : `Covers ${checked === 1 ? 'the only repository' : `all ${plural(checked, 'repository', 'repositories')}`} in this workspace.`;
  if (!failed) return base;
  return `Covers ${plural(checked, 'recently updated repository', 'recently updated repositories')}. ${plural(failed, 'repository', 'repositories')} couldn't be checked.`;
}
