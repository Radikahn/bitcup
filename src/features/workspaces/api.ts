import { path } from '@/api/client';
import { useApiQuery, usePagedQuery, type PagedResult } from '@/api/hooks';
import type { Account, Project, Repository, Workspace } from '@/api/models';
import { quote } from '@/api/query-string';

export interface Membership {
  user: Account;
  workspace?: Workspace;
}

/** `/user/workspaces` sends no display name, so anything that shows one asks here. */
export function useWorkspaceDetails(workspace: string | undefined) {
  return useApiQuery(['workspace', workspace], (client, signal) => client.get<Workspace & { created_on?: string }>(path`/workspaces/${workspace!}`, { signal }), {
    enabled: !!workspace,
    staleTime: 5 * 60_000,
  });
}

export function useProjects(workspace: string, filter?: string) {
  return usePagedQuery<Project>(['projects', workspace], path`/workspaces/${workspace}/projects`, {
    sort: 'name',
    pagelen: 50,
    q: filter,
  });
}

export function useProject(workspace: string, key: string) {
  return useApiQuery(['project', workspace, key], (client, signal) =>
    client.get<Project>(path`/workspaces/${workspace}/projects/${key}`, { signal }),
  );
}

export function useProjectRepositories(workspace: string, key: string) {
  return usePagedQuery<Repository>(['repositories', workspace, 'project', key], path`/repositories/${workspace}`, {
    q: `project.key = ${quote(key)}`,
    sort: '-updated_on',
    pagelen: 30,
  });
}

export function useMembers(workspace: string) {
  return usePagedQuery<Membership>(['members', workspace], path`/workspaces/${workspace}/members`, { pagelen: 100 });
}

/** For lists filtered here as every page arrives: until the last one is in, "nothing found" isn't known. */
export const stillLooking = <T>(result: PagedResult<T>, items: T[]) =>
  ({ ...result, items, isPending: result.isPending || (result.hasNextPage && !result.isError) }) as PagedResult<T>;
