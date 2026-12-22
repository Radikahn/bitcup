import { path, type BitbucketClient } from '@/api/client';
import { useApiQuery } from '@/api/hooks';
import type { Account, Link } from '@/api/models';

export interface SnippetFile {
  links: { self: Link; html?: Link };
}
export interface Snippet {
  type: 'snippet';
  id: string;
  title?: string;
  is_private: boolean;
  created_on: string;
  updated_on: string;
  owner?: Account;
  /** Left out of lists unless asked for. */
  creator?: Account;
  files?: Record<string, SnippetFile>;
  links: { html: Link };
}
export interface SnippetRevision {
  hash: string;
  date: string;
  author?: { raw?: string; user?: Account };
}

export interface FileDraft {
  name: string;
  content: string;
}
export interface SnippetDraft {
  title: string;
  isPrivate: boolean;
  /** New or changed files. */
  files: FileDraft[];
  /** Files to delete, by their current name. */
  removed?: string[];
}

export const snippetPath = (workspace: string, id: string) => path`/snippets/${workspace}/${id}`;

/**
 * `multipart/form-data` as a string. Built by hand because the platform's FormData percent-encodes
 * file names, and Bitbucket stores them literally.
 */
export function snippetBody({ title, isPrivate, files, removed = [] }: SnippetDraft): { body: string; contentType: string } {
  let boundary = 'bitcup-snippet-boundary';
  while (files.some((f) => f.content.includes(boundary)) || title.includes(boundary)) boundary += '-x';
  const part = (name: string, value: string, filename?: string) =>
    `--${boundary}\r\nContent-Disposition: form-data; name="${name}"${filename === undefined ? '' : `; filename="${filename}"`}\r\n` +
    `${filename === undefined ? '' : 'Content-Type: text/plain; charset=utf-8\r\n'}\r\n${value}\r\n`;
  const body = [
    part('title', title),
    part('is_private', String(isPrivate)),
    ...removed.map((name) => part('files', name)),
    ...files.map((f) => part('file', f.content, f.name)),
    `--${boundary}--\r\n`,
  ].join('');
  return { body, contentType: `multipart/form-data; boundary=${boundary}` };
}

export async function saveSnippet(client: BitbucketClient, workspace: string, draft: SnippetDraft, id?: string): Promise<Snippet> {
  const { body, contentType } = snippetBody(draft);
  const response = await client.send(
    id ? 'PUT' : 'POST',
    id ? snippetPath(workspace, id) : path`/snippets/${workspace}`,
    body,
    undefined,
    { 'Content-Type': contentType },
  );
  return JSON.parse(await response.text());
}

export function fileNameError(name: string, others: string[]): string | undefined {
  const value = name.trim();
  if (!value) return 'Give the file a name.';
  if (/[/\\"\r\n]/.test(value) || value === '.' || value === '..') return 'Names can’t contain slashes or quotes.';
  if (others.filter((o) => o.trim() === value).length > 1) return 'Two files can’t share a name.';
  return undefined;
}

export function useSnippet(workspace: string, id: string, revision?: string) {
  return useApiQuery(['snippet', workspace, id, revision ?? 'head'], (client, signal) =>
    client.get<Snippet>(revision ? `${snippetPath(workspace, id)}/${encodeURIComponent(revision)}` : snippetPath(workspace, id), { signal }),
  );
}

/** File links carry the revision, so their contents never change. */
export function useSnippetFile(href: string | undefined) {
  return useApiQuery(['snippet-file', href], (client, signal) => client.getText(href!, { signal }), { enabled: !!href, staleTime: Infinity });
}

export const isBinary = (content: string) => content.includes('\u0000') || content.includes('\uFFFD');

/** 204 means watching, 404 means not. */
export async function isWatching(client: BitbucketClient, workspace: string, id: string, signal?: AbortSignal): Promise<boolean> {
  try {
    await client.send('GET', `${snippetPath(workspace, id)}/watch`, undefined, { signal });
    return true;
  } catch (error) {
    if ((error as { status?: number }).status === 404) return false;
    throw error;
  }
}
