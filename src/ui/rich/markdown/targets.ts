import type { Href } from 'expo-router';

import { encodeFilePath, path as apiPath } from '@/api/client';
import { links } from '@/lib/links';

export interface RepoContext {
  workspace: string;
  repo: string;
  ref?: string;
  /** File the text comes from, so its relative links resolve against its folder. */
  path?: string;
}
export type LinkTarget = { kind: 'app'; href: Href } | { kind: 'web'; url: string };
export type ImageTarget =
  /** In a repository: fetched through the API with the reader's credentials. */
  | { kind: 'repo'; workspace: string; repo: string; ref: string; path: string }
  /** Anywhere else: never with credentials. */
  | { kind: 'web'; url: string };

const COMMIT = /^[0-9a-f]{7,40}$/;

/** Browsers ignore these inside URLs, which is how `java\nscript:` gets past naive checks. */
const clean = (url: string) => url.replace(/[\u0000-\u001f\u007f-\u009f\u00ad\u200b-\u200f\u2028-\u202e\ufeff]/g, '').trim();
const schemeOf = (url: string) => /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1].toLowerCase();

const decode = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
};

/** Where a link leads, or undefined when it can't or shouldn't be followed. */
export function resolveLink(raw: string, repo?: RepoContext): LinkTarget | undefined {
  let url = clean(raw);
  if (url.startsWith('//')) url = `https:${url}`;
  const scheme = schemeOf(url);
  if (scheme === 'http' || scheme === 'https') {
    const own = /^https?:\/\/(?:www\.)?bitbucket\.org(\/.*)$/i.exec(url);
    return (own && bitbucketPage(own[1])) || { kind: 'web', url };
  }
  if (scheme === 'mailto') return { kind: 'web', url };
  if (scheme || !url || url.startsWith('#') || url.startsWith('?') || url.includes('\\') || !repo) return undefined;
  if (url.startsWith(`/${repo.workspace}/${repo.repo}/`)) return bitbucketPage(url) ?? { kind: 'web', url: `https://bitbucket.org${url}` };
  const file = repoPath(url, repo.path);
  if (!file) return undefined;
  return { kind: 'app', href: url.split(/[?#]/)[0].endsWith('/') ? links.source(repo, repo.ref, file) : links.file(repo, file, repo.ref, lineIn(url)) };
}

/** Bitbucket marks lines as #lines-12 or #lines-12:20; other hosts' #L12 turns up in ported docs. */
const lineIn = (url: string) => {
  const line = /#(?:lines-|L)(\d+)/.exec(url)?.[1];
  return line ? Number(line) : undefined;
};

/** bitbucket.org pages BitCup can show itself. */
function bitbucketPage(pathname: string): LinkTarget | undefined {
  const [route] = pathname.split(/[?#]/);
  const [workspace, repo, section, id, ...rest] = route.split('/').slice(1).map(decode);
  if (!workspace || !repo || ['account', 'product', 'dashboard', 'site', 'blog'].includes(workspace) || repo === 'workspace') return undefined;
  const ref = { workspace, repo };
  const app = (href: Href): LinkTarget => ({ kind: 'app', href });
  if (!section) return app(links.repo(ref));
  if (section === 'pull-requests' && !id) return app(links.pullRequests(ref));
  // Links to one comment open on the web, where they can scroll to it.
  if (section === 'pull-requests' && /^\d+$/.test(id) && !pathname.includes('#comment-')) return app(links.pullRequest(ref, Number(id)));
  if (section === 'commits' && COMMIT.test(id ?? '')) return app(links.commit(ref, id));
  const file = rest.filter(Boolean).join('/');
  if (section === 'src' && id && file) return app(route.endsWith('/') ? links.source(ref, id, file) : links.file(ref, file, id, lineIn(pathname)));
  return undefined;
}

export function resolveImage(raw: string, repo?: RepoContext): ImageTarget | undefined {
  let url = clean(raw);
  if (url.startsWith('//')) url = `https:${url}`;
  const scheme = schemeOf(url);
  if (scheme === 'https') {
    // Pages under bitbucket.org need a browser session, but the API serves the same files.
    const own = /^https:\/\/(?:www\.)?bitbucket\.org\/([^/]+)\/([^/]+)\/(?:raw|src)\/([^/]+)\/([^?#]+)/i.exec(url);
    if (own) {
      const [workspace, name, ref] = own.slice(1, 4).map(decode);
      const file = repoPath(own[4]);
      return file ? { kind: 'repo', workspace, repo: name, ref, path: file } : undefined;
    }
    return { kind: 'web', url };
  }
  if (scheme || !url || url.includes('\\') || !repo) return undefined;
  const file = repoPath(url, repo.path);
  return file ? { kind: 'repo', workspace: repo.workspace, repo: repo.repo, ref: repo.ref ?? 'HEAD', path: file } : undefined;
}

/** API path of a repository image. `commit` stands in for refs with slashes, which can't be in the path. */
export const imagePath = (image: Extract<ImageTarget, { kind: 'repo' }>, commit = image.ref) =>
  `${apiPath`/repositories/${image.workspace}/${image.repo}/src/${commit}`}/${encodeFilePath(image.path)}`;

/** Resolves `.` and `..` without ever leaving the repository. */
function repoPath(url: string, from?: string): string {
  const [relative] = url.split(/[?#]/);
  const parts = relative.startsWith('/') || !from ? [] : from.split('/').slice(0, -1);
  for (const part of decode(relative).split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return parts.join('/');
}

export const isCommitHash = (word: string) => COMMIT.test(word) && (word.length === 40 || (/\d/.test(word) && /[a-f]/.test(word)));
