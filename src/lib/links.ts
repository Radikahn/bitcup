import type { Href } from 'expo-router';

/**
 * Every cross-feature destination in the app. Link through these instead of writing paths,
 * so features don't need to know each other's routes. links-test.ts checks that each one
 * has a screen.
 *
 * Refs and file paths can contain slashes, so they travel as query params.
 */
const href = (pathname: string, params: Record<string, string | number | undefined> = {}): Href => {
  const query = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`)
    .join('&');
  return (query ? `${pathname}?${query}` : pathname) as Href;
};
const e = encodeURIComponent;

export interface RepoRef {
  workspace: string;
  repo: string;
}
const base = ({ workspace, repo }: RepoRef) => `/repo/${e(workspace)}/${e(repo)}`;

export const links = {
  // Repositories feature
  repo: (r: RepoRef) => href(base(r)),
  newRepo: (workspace?: string) => href('/repo/new', { workspace }),
  source: (r: RepoRef, ref?: string, path?: string) => href(`${base(r)}/source`, { ref, path }),
  file: (r: RepoRef, path: string, ref?: string, line?: number) => href(`${base(r)}/file`, { path, ref, line }),
  commits: (r: RepoRef, ref?: string) => href(`${base(r)}/commits`, { ref }),
  commit: (r: RepoRef, hash: string) => href(`${base(r)}/commit/${e(hash)}`),
  branches: (r: RepoRef) => href(`${base(r)}/branches`),
  tags: (r: RepoRef) => href(`${base(r)}/tags`),
  downloads: (r: RepoRef) => href(`${base(r)}/downloads`),

  // Pull requests feature
  pullRequests: (r: RepoRef) => href(`${base(r)}/pull-requests`),
  pullRequest: (r: RepoRef, id: number) => href(`${base(r)}/pull-requests/${id}`),
  pullRequestFiles: (r: RepoRef, id: number, path?: string) => href(`${base(r)}/pull-requests/${id}/files`, { path }),
  newPullRequest: (r: RepoRef, source?: string, destination?: string) => href(`${base(r)}/pull-requests/new`, { source, destination }),

  // Pipelines feature
  pipelines: (r: RepoRef) => href(`${base(r)}/pipelines`),
  /** `id` is a UUID or a build number. */
  pipeline: (r: RepoRef, id: string) => href(`${base(r)}/pipelines/${e(id)}`),
  runPipeline: (r: RepoRef, ref?: string) => href(`${base(r)}/pipelines/run`, { ref }),
  deployments: (r: RepoRef) => href(`${base(r)}/deployments`),
  pipelineSettings: (r: RepoRef) => href(`${base(r)}/pipelines/settings`),

  // Workspaces feature
  workspace: (workspace: string) => href(`/workspace/${e(workspace)}`),
  project: (workspace: string, key: string) => href(`/workspace/${e(workspace)}/projects/${e(key)}`),
  user: (workspace: string, id: string) => href(`/workspace/${e(workspace)}/members/${e(id)}`),
  snippets: (workspace: string) => href(`/workspace/${e(workspace)}/snippets`),
  snippet: (workspace: string, id: string) => href(`/workspace/${e(workspace)}/snippets/${e(id)}`),

  // Administration feature
  repoSettings: (r: RepoRef) => href(`${base(r)}/settings`),
  projectSettings: (workspace: string, key: string) => href(`/workspace/${e(workspace)}/projects/${e(key)}/settings`),
  workspaceSettings: (workspace: string) => href(`/workspace/${e(workspace)}/settings`),
  accountKeys: () => href('/account/keys'),

  // Accounts feature. The first sign-in is automatic (see app/_layout.tsx); this adds another, or
  // renews the account whose session id is passed.
  addAccount: (renew?: string) => href('/account/add', { renew }),
};

/** The run a build status points at, when it came from Pipelines. Other tools' builds open in the browser. */
export function pipelineFromUrl(url: string): Href | undefined {
  const match = /^https:\/\/bitbucket\.org\/([^/]+)\/([^/]+)\/(?:pipelines|addon\/pipelines\/home#!)\/results\/(\d+)/.exec(url);
  if (!match) return undefined;
  const [, workspace, repo, number] = match;
  try {
    return links.pipeline({ workspace: decodeURIComponent(workspace), repo: decodeURIComponent(repo) }, number);
  } catch {
    return undefined; // Whoever reports a build writes this address, and stray percent signs can't be decoded.
  }
}
