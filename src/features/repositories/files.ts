/** Pure rules about paths, file kinds and names. */
import { encodeFilePath } from '@/api/client';
import type { CommitFile } from '@/api/models';
import type { RepoRef } from '@/lib/links';

/** Above this, highlighting on a phone stutters, so the reader has to ask for it. */
export const MAX_INLINE_BYTES = 300_000;
/** Above this, loading into a text view risks running out of memory. */
export const MAX_TEXT_BYTES = 2_000_000;
export const MAX_IMAGE_BYTES = 10_000_000;

export const basename = (path: string) => path.slice(path.lastIndexOf('/') + 1);
export const dirname = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
export const joinPath = (dir: string, name: string) => (dir ? `${dir}/${name}` : name);
const extension = (path: string) => /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';

export const isMarkdown = (path: string) => ['md', 'markdown', 'mdown', 'mkd'].includes(extension(path));
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico', 'heic', 'svg'];

export type FileKind = 'submodule' | 'symlink' | 'lfs' | 'image' | 'binary' | 'large' | 'too-large' | 'markdown' | 'text';

export function fileKind(file: Pick<CommitFile, 'path' | 'size' | 'mimetype' | 'attributes'>): FileKind {
  const attributes = file.attributes ?? [];
  const size = file.size ?? 0;
  if (attributes.includes('subrepository')) return 'submodule';
  if (attributes.includes('link')) return 'symlink';
  if (attributes.includes('lfs')) return 'lfs';
  if ((file.mimetype?.startsWith('image/') || IMAGE_EXTENSIONS.includes(extension(file.path))) && size <= MAX_IMAGE_BYTES) return 'image';
  if (attributes.includes('binary')) return 'binary';
  if (size > MAX_TEXT_BYTES) return 'too-large';
  if (size > MAX_INLINE_BYTES) return 'large';
  return isMarkdown(file.path) ? 'markdown' : 'text';
}

/** Catches binary files the API didn't flag, and encodings that saving as UTF-8 would damage. */
export const looksBinary = (content: string) => content.includes('\u0000');
export const isLossyText = (content: string) => content.includes('\uFFFD');

/** The best README among a directory's file paths, or undefined. */
export function findReadme(paths: string[]): string | undefined {
  const rank = (path: string) => {
    const match = /^readme(?:\.(md|markdown|mdown|mkd|txt|rst|adoc|textile))?$/i.exec(basename(path));
    if (!match) return -1;
    return isMarkdown(path) ? 2 : match[1] ? 0 : 1;
  };
  return paths.filter((p) => rank(p) >= 0).sort((a, b) => rank(b) - rank(a))[0];
}

/** Where a symlink points, or null if it leaves the repository. */
export function resolveLink(from: string, target: string): string | null {
  if (target.startsWith('/')) return null;
  const parts = dirname(from) ? dirname(from).split('/') : [];
  for (const part of target.trim().split('/')) {
    if (part === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/') || null;
}

/** The URL segment Bitbucket derives from a repository name. */
export const slugify = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
/** Without any, Bitbucket would make the URL a row of dashes. */
export const NAME_NEEDS_LATIN = 'Use at least one letter from a to z, or a number. The URL is made from them.';

const shellWord = (value: string) => (/^[\w./-]+$/.test(value) ? value : `'${value.replace(/'/g, `'\\''`)}'`);
export const checkoutCommand = (kind: 'branch' | 'tag', name: string) =>
  kind === 'branch'
    ? `git fetch origin && git switch ${shellWord(name)}`
    : `git fetch origin --tags && git checkout ${shellWord(`tags/${name}`)}`;

const webRepo = ({ workspace, repo }: RepoRef) => `https://bitbucket.org/${encodeURIComponent(workspace)}/${encodeURIComponent(repo)}`;
export const webUrl = {
  repo: webRepo,
  /** Pinned to a commit, so it keeps pointing at the same text. */
  file: (r: RepoRef, hash: string, path: string, line?: string) =>
    `${webRepo(r)}/src/${hash}/${encodeFilePath(path)}${line ? `#lines-${line}` : ''}`,
  commit: (r: RepoRef, hash: string) => `${webRepo(r)}/commits/${hash}`,
};
