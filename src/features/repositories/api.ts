import { encodeFilePath, path, type BitbucketClient } from '@/api/client';
import { ApiError } from '@/api/errors';
import type { Branch, Commit, Tag } from '@/api/models';
import type { RepoRef } from '@/lib/links';
import type { ResolvedRef } from './types';

export const repoPath = ({ workspace, repo }: RepoRef) => path`/repositories/${workspace}/${repo}`;
/** Everything about one repository lives under this key, so a commit can invalidate all of it. */
export const repoKey = ({ workspace, repo }: RepoRef) => ['repository', workspace, repo] as const;
/** Directory paths end in a slash. `hash` must be a commit: branch names with slashes don't work here. */
export const srcPath = (r: RepoRef, hash: string, filePath = '') => `${repoPath(r)}/src/${hash}/${encodeFilePath(filePath)}`;
export const directoryPath = (r: RepoRef, hash: string, directory = '') => srcPath(r, hash, directory ? `${directory}/` : '');
export const refPath = (r: RepoRef, kind: 'branches' | 'tags', name: string) => `${repoPath(r)}/refs/${kind}/${encodeURIComponent(name)}`;

export const isNotFound = (error: unknown) => error instanceof ApiError && error.kind === 'not-found';

async function orNull<T>(request: Promise<T>): Promise<T | null> {
  try {
    return await request;
  } catch (error) {
    if (isNotFound(error)) return null;
    throw error;
  }
}

export const getBranch = (client: BitbucketClient, r: RepoRef, name: string, signal?: AbortSignal) =>
  orNull(client.get<Branch>(refPath(r, 'branches', name), { signal }));

/** Bitbucket refuses a new fork with 403 for a few seconds, until the copy is finished. */
export async function waitForFork(client: BitbucketClient, r: RepoRef) {
  for (let tries = 0; tries < 10; tries++) {
    try {
      await client.get(repoPath(r));
      return;
    } catch (error) {
      if (!(error instanceof ApiError && error.kind === 'forbidden')) return;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
}

/** Turns a branch name, tag name or hash into the commit it names. */
export async function resolveRef(client: BitbucketClient, r: RepoRef, ref: string, signal?: AbortSignal): Promise<ResolvedRef> {
  if (/^[0-9a-f]{40}$/i.test(ref)) return { name: ref, hash: ref, kind: 'commit' };
  const branch = await getBranch(client, r, ref, signal);
  if (branch) return { name: ref, hash: branch.target.hash, kind: 'branch' };
  const tag = await orNull(client.get<Tag>(refPath(r, 'tags', ref), { signal }));
  if (tag) return { name: ref, hash: tag.target.hash, kind: 'tag' };
  const commit = ref.includes('/') ? null : await orNull(client.get<Commit>(`${repoPath(r)}/commit/${encodeURIComponent(ref)}`, { signal }));
  if (commit) return { name: ref, hash: commit.hash, kind: 'commit' };
  throw new ApiError('not-found', `There's no branch, tag or commit called "${ref}".`, 404);
}
