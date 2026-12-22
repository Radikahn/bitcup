/** Destinations only this feature needs. Ones other features link to are in src/lib/links.ts. */
import type { Href } from 'expo-router';

import { links, type RepoRef } from '@/lib/links';

const under = (base: Href, rest: string, params: Record<string, string | undefined> = {}): Href => {
  const query = Object.entries(params)
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}=${encodeURIComponent(value!)}`)
    .join('&');
  return `${base as string}${rest}${query ? `?${query}` : ''}` as Href;
};
const e = encodeURIComponent;
const settings = (repo: RepoRef, rest: string, params?: Record<string, string | undefined>) => under(links.pipelineSettings(repo), rest, params);
const workspaceSettings = (workspace: string, rest = '') => `/workspace/${e(workspace)}/settings/pipelines${rest}` as Href;

export const routes = {
  step: (repo: RepoRef, pipeline: string, step: string) => under(links.pipeline(repo, pipeline), `/steps/${e(step)}`),
  report: (repo: RepoRef, pipeline: string, report: string, commit: string) =>
    under(links.pipeline(repo, pipeline), `/reports/${e(report)}`, { commit }),
  run: (repo: RepoRef, params: { ref?: string; refType?: string; commit?: string; definition?: string }) =>
    under(links.pipelines(repo), '/run', params),

  variables: (repo: RepoRef) => settings(repo, '/variables'),
  schedules: (repo: RepoRef) => settings(repo, '/schedules'),
  schedule: (repo: RepoRef, uuid?: string) => settings(repo, '/schedule', { uuid }),
  caches: (repo: RepoRef) => settings(repo, '/caches'),
  runners: (repo: RepoRef) => settings(repo, '/runners'),
  ssh: (repo: RepoRef) => settings(repo, '/ssh'),

  environment: (repo: RepoRef, uuid: string) => under(links.deployments(repo), `/${e(uuid)}`),
  environmentVariables: (repo: RepoRef, uuid: string) => under(links.deployments(repo), `/${e(uuid)}/variables`),

  workspaceSettings,
  workspaceVariables: (workspace: string) => workspaceSettings(workspace, '/variables'),
  workspaceRunners: (workspace: string) => workspaceSettings(workspace, '/runners'),
};
