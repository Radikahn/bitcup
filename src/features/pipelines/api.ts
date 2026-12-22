import { useQueryClient, type InfiniteData, type QueryKey } from '@tanstack/react-query';
import { useLocalSearchParams } from 'expo-router';

import { path, type Page } from '@/api/client';
import { ApiError } from '@/api/errors';
import { useApiQuery, usePagedQuery } from '@/api/hooks';
import type { RepoRef } from '@/lib/links';
import { describeStatus } from './status';
import type { Pipeline, Step } from './types';

export const repoPath = ({ workspace, repo }: RepoRef) => path`/repositories/${workspace}/${repo}`;
export const repoKey = (kind: string, { workspace, repo }: RepoRef) => [kind, workspace, repo] as const;
/** Home's list, which spans a workspace. */
export const RECENT = 'recent-pipelines';

/** The repository named by the route. */
export function useRepoRef(): RepoRef {
  const { workspace, repo } = useLocalSearchParams<{ workspace: string; repo: string }>();
  return { workspace, repo };
}

export interface PipelineFilters {
  /** PASSED, FAILED, PAUSED, BUILDING, PENDING or STOPPED. */
  status?: string;
  branch?: string;
}

export function usePipelines(repo: RepoRef, { status, branch }: PipelineFilters = {}) {
  return usePagedQuery<Pipeline>(repoKey('pipelines', repo), `${repoPath(repo)}/pipelines`, {
    sort: '-created_on',
    pagelen: 25,
    status,
    'target.branch': branch,
  });
}

export function usePipeline(repo: RepoRef, uuid: string) {
  return useApiQuery([...repoKey('pipeline', repo), uuid], (client, signal) =>
    client.get<Pipeline>(`${repoPath(repo)}${path`/pipelines/${uuid}`}`, { signal }),
  );
}

/**
 * Build links name a run by its number. Bitbucket finds a run that way but not its logs, so
 * everything else goes by UUID. Seeds the run itself, so it isn't fetched twice.
 */
export function usePipelineByNumber(repo: RepoRef, number: string | undefined) {
  const queryClient = useQueryClient();
  return useApiQuery(
    [...repoKey('pipeline-number', repo), number],
    async (client, signal) => {
      const pipeline = await client.get<Pipeline>(`${repoPath(repo)}/pipelines/${number!}`, { signal });
      queryClient.setQueryData([...repoKey('pipeline', repo), pipeline.uuid], pipeline);
      return pipeline.uuid;
    },
    { enabled: !!number, staleTime: Infinity },
  );
}

export function useSteps(repo: RepoRef, uuid: string) {
  return useApiQuery([...repoKey('pipeline', repo), uuid, 'steps'], (client, signal) =>
    client.getAll<Step>(`${repoPath(repo)}${path`/pipelines/${uuid}/steps`}`, { query: { pagelen: 100 }, signal }),
  );
}

export type PipelinesSetup = 'enabled' | 'disabled' | 'never-configured';

export function usePipelinesSetup(repo: RepoRef) {
  return useApiQuery(repoKey('pipelines-config', repo), async (client, signal): Promise<PipelinesSetup> => {
    try {
      const config = await client.get<{ enabled: boolean }>(`${repoPath(repo)}/pipelines_config`, { signal });
      return config.enabled ? 'enabled' : 'disabled';
    } catch (error) {
      // A repository that never had Pipelines on has no configuration at all.
      if (error instanceof ApiError && error.kind === 'not-found') return 'never-configured';
      throw error;
    }
  });
}

export const isActive = (item: Pick<Pipeline | Step, 'state'>) => describeStatus(item.state).active;

/**
 * Edits a cached paged list in place. Bitbucket's lists lag several seconds behind its writes,
 * so refetching right after a change would bring the old list back.
 */
export function usePatchList<T extends { uuid: string }>(key: QueryKey) {
  const queryClient = useQueryClient();
  const patch = (change: (values: T[], page: number) => T[]) =>
    queryClient.setQueriesData<InfiniteData<Page<T>>>(
      { queryKey: key },
      (data) => data && { ...data, pages: data.pages.map((page, i) => ({ ...page, values: change(page.values, i) })) },
    );
  return {
    add: (item: T) => patch((values, page) => (page === 0 ? [item, ...values.filter((v) => v.uuid !== item.uuid)] : values)),
    replace: (item: T) => patch((values) => values.map((v) => (v.uuid === item.uuid ? item : v))),
    remove: (uuid: string) => patch((values) => values.filter((v) => v.uuid !== uuid)),
  };
}
