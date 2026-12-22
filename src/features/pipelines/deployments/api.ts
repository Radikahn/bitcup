import { usePagedQuery } from '@/api/hooks';
import type { RepoRef } from '@/lib/links';
import { repoKey, repoPath } from '../api';
import type { Deployment, Environment } from '../types';

export const environmentsKey = (repo: RepoRef) => repoKey('environments', repo);
export const environmentsUrl = (repo: RepoRef) => `${repoPath(repo)}/environments`;

export function useEnvironments(repo: RepoRef) {
  return usePagedQuery<Environment>(environmentsKey(repo), environmentsUrl(repo), { pagelen: 100 });
}

export function useDeployments(repo: RepoRef, environment: string) {
  const result = usePagedQuery<Deployment>([...repoKey('deployments', repo), environment], `${repoPath(repo)}/deployments`, {
    environment,
    sort: '-state.started_on',
    pagelen: 25,
  });
  // Never show another environment's history, whatever the filter let through.
  return { ...result, items: result.items.filter((d) => d.environment?.uuid === environment) };
}
