import type { BitbucketClient } from '@/api/client';
import { ApiError } from '@/api/errors';
import type { MergeStrategy, PullRequest } from '@/api/models';
import { fetchPullRequest, pullRequestPath } from './queries';
import type { MergeCheck, PullRequestRef, QueueEntry } from './types';

export const STRATEGIES: Record<MergeStrategy, { title: string; detail: string }> = {
  merge_commit: { title: 'Merge commit', detail: 'Keeps every commit and adds one that joins the branches.' },
  squash: { title: 'Squash', detail: 'Combines everything into a single commit.' },
  fast_forward: { title: 'Fast forward', detail: 'Moves the branch forward with no new commit. Only works when it is up to date.' },
  squash_fast_forward: { title: 'Squash, fast forward only', detail: 'One combined commit. Only works when the source branch is up to date.' },
  rebase_fast_forward: { title: 'Rebase, fast forward', detail: 'Replays each commit on top of the destination, with no merge commit.' },
  rebase_merge: { title: 'Rebase, merge commit', detail: 'Replays each commit, then adds a merge commit.' },
};
const QUEUE_STRATEGIES: MergeStrategy[] = ['merge_commit', 'squash', 'rebase_merge'];

/** These reuse the existing commits, so there is no message to write. */
export const writesMessage = (strategy: MergeStrategy) => strategy !== 'fast_forward' && strategy !== 'rebase_fast_forward';

/** What the destination branch allows, narrowed to what a merge queue can do. */
export function allowedStrategies(pr: PullRequest, queued: boolean): { options: MergeStrategy[]; initial: MergeStrategy } {
  const { merge_strategies, default_merge_strategy } = pr.destination.branch;
  const known = (merge_strategies ?? ['merge_commit']).filter((s) => s in STRATEGIES);
  const options = queued ? known.filter((s) => QUEUE_STRATEGIES.includes(s)) : known;
  const usable = options.length ? options : known;
  return { options: usable, initial: default_merge_strategy && usable.includes(default_merge_strategy) ? default_merge_strategy : usable[0] };
}

/** Bitbucket's own default. When it isn't edited we don't send it, so Bitbucket can add who approved. */
export const defaultMergeMessage = (pr: PullRequest) => `Merged in ${pr.source.branch.name} (pull request #${pr.id})\n\n${pr.title}`;

export const findQueue = (checks: MergeCheck[] | undefined) => checks?.find((c) => c.type === 'merge_queue_check')?.merge_queue;

export interface MergeOptions {
  strategy: MergeStrategy;
  message?: string;
  closeSourceBranch: boolean;
}
export type MergeOutcome =
  | { status: 'merged' }
  | { status: 'queued'; entry?: QueueEntry }
  /** Still going after we stopped waiting. It may yet succeed. */
  | { status: 'unfinished' };

interface Waiting {
  signal?: AbortSignal;
  onWaiting?: () => void;
  /** Milliseconds between polls, and how many to make. */
  delays?: number[];
}
const DELAYS = [1000, 1000, 2000, 2000, ...Array<number>(22).fill(5000)]; // about two minutes

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new Error('Aborted'));
    const timer = setTimeout(done, ms);
    const stop = () => (clearTimeout(timer), reject(new Error('Aborted')));
    function done() {
      signal?.removeEventListener('abort', stop);
      resolve();
    }
    signal?.addEventListener('abort', stop, { once: true });
  });

/**
 * Merges, or joins the merge queue. Bitbucket answers 200 when it finished, or 202 with a URL to poll
 * when the merge is slow or queued. Failures throw an ApiError worded for the reader.
 */
export async function mergePullRequest(client: BitbucketClient, ref: PullRequestRef, options: MergeOptions, waiting: Waiting = {}): Promise<MergeOutcome> {
  let location: string | null;
  try {
    const response = await client.send('POST', `${pullRequestPath(ref)}/merge`, {
      type: 'pullrequest_merge_parameters',
      merge_strategy: options.strategy,
      close_source_branch: options.closeSourceBranch,
      ...(options.message ? { message: options.message } : {}),
    });
    if (response.status !== 202) return { status: 'merged' };
    location = response.headers.get('Location');
  } catch (error) {
    // The request can time out while the merge itself goes through, so look before reporting failure.
    if (mayHaveMerged(error) && (await isMerged(client, ref))) return { status: 'merged' };
    throw explainMergeError(error);
  }
  waiting.onWaiting?.();
  return waitForMerge(client, ref, location, waiting);
}

type TaskStatus = { task_status: 'PENDING' | 'SUCCESS'; queued_pullrequest?: QueueEntry };

async function waitForMerge(client: BitbucketClient, ref: PullRequestRef, location: string | null, { signal, delays = DELAYS }: Waiting): Promise<MergeOutcome> {
  for (const [attempt, delay] of delays.entries()) {
    await sleep(delay, signal);
    try {
      if (location) {
        const status = await client.get<TaskStatus>(location, { signal });
        if (status.task_status === 'SUCCESS') return { status: 'merged' };
        if (status.queued_pullrequest) return { status: 'queued', entry: status.queued_pullrequest };
      }
      // An expired task stays "pending" for ever, so the pull request has the last word.
      if (!location || attempt % 4 === 3) {
        const pr = await fetchPullRequest(client, ref, signal);
        if (pr.state === 'MERGED') return { status: 'merged' };
        if (pr.queued) return { status: 'queued' };
      }
    } catch (error) {
      if (signal?.aborted) throw error;
      // A dropped poll says nothing about the merge.
      if (!(error instanceof ApiError) || ['network', 'rate-limited', 'server'].includes(error.kind)) continue;
      throw explainMergeError(error);
    }
  }
  return { status: 'unfinished' };
}

const mayHaveMerged = (error: unknown) => error instanceof ApiError && (error.kind === 'network' || error.status === 555 || error.status === 504);
const isMerged = (client: BitbucketClient, ref: PullRequestRef) =>
  fetchPullRequest(client, ref).then(
    (pr) => pr.state === 'MERGED',
    () => false,
  );

export function explainMergeError(error: unknown): unknown {
  if (!(error instanceof ApiError)) return error;
  const say = (message: string) => new ApiError(error.kind, message, error.status, error.fields, error.requiredScopes, error.retryAfterSeconds);
  if (error.status === 409) return say('One of the branches changed while merging. Check the latest changes, then try again.');
  if (error.status === 555 || error.status === 504) return say('The merge took too long and Bitbucket stopped waiting. Refresh to see whether it went through before trying again.');
  if (error.status === 503) return say("Bitbucket couldn't check the merge queue. Try again in a moment.");
  return error;
}
