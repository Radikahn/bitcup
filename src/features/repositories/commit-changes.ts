import type { BitbucketClient } from '@/api/client';
import { ApiError, errorMessage } from '@/api/errors';
import type { RepoRef } from '@/lib/links';
import { repoPath } from './api';

export interface Change {
  message: string;
  branch: string;
  /** The commit the edit was based on. Bitbucket refuses if the branch has moved past it. */
  parent?: string;
  /** New contents by path; null deletes the file. */
  files: Record<string, string | null>;
}

/**
 * Creates one commit. Form-encoded on purpose: it keeps text byte for byte, takes any file name,
 * and leaves an executable file executable. Returns the new commit's hash.
 */
export async function commitChange(client: BitbucketClient, r: RepoRef, { message, branch, parent, files }: Change): Promise<string> {
  const fields: [string, string][] = [['message', message], ['branch', branch]];
  if (parent) fields.push(['parents', parent]);
  for (const [filePath, content] of Object.entries(files)) {
    // The leading slash stops a file called "message" or "branch" being read as that setting.
    fields.push(content === null ? ['files', `/${filePath}`] : [`/${filePath}`, content]);
  }
  const body = fields.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
  const response = await client.send('POST', `${repoPath(r)}/src`, body, undefined, {
    'Content-Type': 'application/x-www-form-urlencoded',
  });
  return response.headers.get('Location')?.split('/').pop() ?? '';
}

export type CommitFailure = { kind: 'moved' | 'restricted' | 'other'; message: string };

/** The real API answers 400 for both a moved head and a restricted branch, so the message decides. */
export function describeCommitFailure(error: unknown): CommitFailure {
  const message = errorMessage(error);
  const status = error instanceof ApiError ? error.status : 0;
  if (status === 409 || /parent commit specified/i.test(message)) return { kind: 'moved', message };
  if (status === 403 || /push access|permission|restrict|pull request|pre-receive/i.test(message)) return { kind: 'restricted', message };
  return { kind: 'other', message };
}
