import { useLocalSearchParams, type Href } from 'expo-router';

import { path } from '@/api/client';
import { links } from '@/lib/links';

/** What is being administered. Most screens work at more than one of these levels. */
export type Scope =
  | { kind: 'repo'; workspace: string; repo: string }
  | { kind: 'project'; workspace: string; key: string }
  | { kind: 'workspace'; workspace: string };

/** Read from the route, so one screen component serves every level. */
export function useScope(): Scope {
  const { workspace, repo, key } = useLocalSearchParams<{ workspace: string; repo?: string; key?: string }>();
  if (repo) return { kind: 'repo', workspace, repo };
  if (key) return { kind: 'project', workspace, key };
  return { kind: 'workspace', workspace };
}

export function apiPath(scope: Scope): string {
  if (scope.kind === 'repo') return path`/repositories/${scope.workspace}/${scope.repo}`;
  if (scope.kind === 'project') return path`/workspaces/${scope.workspace}/projects/${scope.key}`;
  return path`/workspaces/${scope.workspace}`;
}

/** For query keys. */
export const scopeKey = (scope: Scope) => [
  scope.kind,
  scope.workspace,
  scope.kind === 'repo' ? scope.repo : scope.kind === 'project' ? scope.key : '',
];

/** How confirmations and headings name the thing being changed. */
export function scopeName(scope: Scope): string {
  if (scope.kind === 'repo') return `${scope.workspace}/${scope.repo}`;
  if (scope.kind === 'project') return `project ${scope.key}`;
  return `workspace ${scope.workspace}`;
}

export function settingsHref(scope: Scope, page = '', params: Record<string, string> = {}): Href {
  const root =
    scope.kind === 'repo'
      ? links.repoSettings(scope)
      : scope.kind === 'project'
        ? links.projectSettings(scope.workspace, scope.key)
        : links.workspaceSettings(scope.workspace);
  const query = Object.entries(params)
    .map(([k, v]) => `${k}=${encodeURIComponent(v)}`)
    .join('&');
  return `${root as string}${page ? `/${page}` : ''}${query ? `?${query}` : ''}` as Href;
}
