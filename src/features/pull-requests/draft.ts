import type { BitbucketClient, Page } from '@/api/client';
import { ApiError } from '@/api/errors';
import type { Account, Commit, PullRequest } from '@/api/models';
import { and, quote } from '@/api/query-string';
import { firstLine } from '@/lib/format';
import { fetchPullRequest, pullRequestPath, repoPath, type RepoCoords } from './queries';
import type { PullRequestRef } from './types';

export interface PullRequestDraft {
  title: string;
  description: string;
  source: string;
  destination: string;
  reviewers: Account[];
  closeSourceBranch: boolean;
  draft: boolean;
}

/** "feature/cart-discounts" → "Cart discounts"; keeps issue keys such as ABC-12. */
export function titleFromBranch(branch: string): string {
  const name = branch.split('/').pop()!;
  const words = name.replace(/([A-Z]{2,}-\d+)|[-_]+/g, (_, key?: string) => key ?? ' ').replace(/\s+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** One commit speaks for itself; several become a list, oldest first. `commits` is newest first. */
export function defaultsFrom(branch: string, commits: Pick<Commit, 'message'>[]): { title: string; description: string } {
  if (commits.length === 1) {
    const [{ message }] = commits;
    const title = firstLine(message);
    return { title, description: message.slice(title.length).trim() };
  }
  return { title: titleFromBranch(branch), description: [...commits].reverse().map((c) => `- ${firstLine(c.message)}`).join('\n') };
}

/** The open pull request between the same branches, if any. Forks may reuse branch names, so the repository counts too. */
export async function findOpenPullRequest(client: BitbucketClient, repo: RepoCoords, source: string, destination: string, signal?: AbortSignal): Promise<PullRequest | null> {
  const page = await client.get<Page<PullRequest>>(`${repoPath(repo)}/pullrequests`, {
    query: { state: 'OPEN', q: and(`source.branch.name = ${quote(source)}`, `destination.branch.name = ${quote(destination)}`), pagelen: 50 },
    signal,
  });
  const fullName = `${repo.workspace}/${repo.repo}`.toLowerCase();
  return page.values.find((pr) => pr.source.repository?.full_name.toLowerCase() === fullName) ?? null;
}

export class DuplicatePullRequest extends Error {
  constructor(readonly existing: PullRequest) {
    super(`#${existing.id} is already open between these branches.`);
  }
}

const people = (reviewers: Account[]) => reviewers.map(({ uuid }) => ({ uuid }));

export async function createPullRequest(client: BitbucketClient, repo: RepoCoords, draft: PullRequestDraft): Promise<PullRequest> {
  // Bitbucket doesn't refuse a duplicate. It overwrites the open pull request's title, description
  // and reviewers and answers 201, so this check is what protects someone's work.
  const existing = await findOpenPullRequest(client, repo, draft.source, draft.destination);
  if (existing) throw new DuplicatePullRequest(existing);
  return client
    .post<PullRequest>(`${repoPath(repo)}/pullrequests`, {
      title: draft.title.trim(),
      description: draft.description,
      source: { branch: { name: draft.source } },
      destination: { branch: { name: draft.destination } },
      reviewers: people(draft.reviewers),
      close_source_branch: draft.closeSourceBranch,
      draft: draft.draft,
    })
    .catch((error: unknown) => {
      throw explainSaveError(error);
    });
}

export type Edits = Partial<Omit<PullRequestDraft, 'source'>>;

/** Someone else rewrote text that is about to be replaced. */
export class ConflictingEdit extends Error {
  constructor(
    readonly field: 'title' | 'description',
    readonly latest: PullRequest,
  ) {
    super(`Someone else changed the ${field} while you were editing.`);
  }
}

/**
 * PUT replaces the reviewer list, so everything is always sent. It is read again first, because a copy
 * from when the screen loaded could undo a teammate's edit. `original` is that copy: it tells what was
 * really changed here from what was changed elsewhere since.
 */
export async function updatePullRequest(client: BitbucketClient, ref: PullRequestRef, changes: Edits, original: Edits = {}): Promise<PullRequest> {
  const pr = await fetchPullRequest(client, ref);
  for (const field of ['title', 'description'] as const) {
    const [mine, before, theirs] = [changes[field], original[field], pr[field] ?? ''];
    if (mine !== undefined && before !== undefined && theirs !== before && theirs !== mine) throw new ConflictingEdit(field, pr);
  }
  let reviewers = pr.reviewers ?? [];
  if (changes.reviewers) {
    const has = (list: Account[], one: Account) => list.some(({ uuid }) => uuid === one.uuid);
    const { reviewers: after } = changes;
    const before = original.reviewers ?? reviewers;
    reviewers = [...reviewers.filter((r) => !has(before, r) || has(after, r)), ...after.filter((r) => !has(before, r) && !has(reviewers, r))];
  }
  return client
    .put<PullRequest>(pullRequestPath(ref), {
      title: (changes.title ?? pr.title).trim(),
      description: changes.description ?? pr.description ?? '',
      destination: { branch: { name: changes.destination ?? pr.destination.branch.name } },
      reviewers: people(reviewers),
      close_source_branch: changes.closeSourceBranch ?? pr.close_source_branch ?? false,
      draft: changes.draft ?? pr.draft ?? false,
    })
    .catch((error: unknown) => {
      throw explainSaveError(error);
    });
}

export function explainSaveError(error: unknown): unknown {
  if (!(error instanceof ApiError) || error.kind !== 'invalid') return error;
  const say = (message: string) => new ApiError(error.kind, message, error.status, error.fields);
  if (/no changes to be pulled/i.test(error.message)) return say('There is nothing to merge: the destination already has every commit on this branch.');
  if (/must be different/i.test(error.message)) return say('Choose two different branches.');
  const missing = /branch not found: (.+)/i.exec(error.message);
  if (missing) return say(`The branch ${missing[1]} no longer exists.`);
  return error;
}
