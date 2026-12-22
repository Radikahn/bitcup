/** The things that change a run: start, stop, run again and release a manual step. */
import { useMutation, useQueryClient } from '@tanstack/react-query';

import { path } from '@/api/client';
import type { BitbucketClient } from '@/api/client';
import { useClient } from '@/auth/session-provider';
import type { RepoRef } from '@/lib/links';
import { hapticSuccess, showError } from '@/ui';
import { RECENT, repoKey, repoPath } from './api';
import { explain, explainRun, MAY_HAVE_STARTED_MESSAGE, mayHaveStarted } from './errors';
import type { Pipeline, Step, Target } from './types';

/** A settings write: haptic when it works, an explained alert when it doesn't. */
export function useChange<TArgs, TResult>(
  failure: string,
  change: (client: BitbucketClient, args: TArgs) => Promise<TResult>,
  onDone: (result: TResult, args: TArgs) => void,
  onFail?: () => void,
) {
  const client = useClient();
  return useMutation({
    mutationFn: (args: TArgs) => change(client, args),
    gcTime: 0, // Finished mutations keep what was sent, which can be a secret.
    onSuccess: (result, args) => {
      hapticSuccess();
      onDone(result, args);
    },
    onError: (error) => {
      showError(failure, explain(error));
      onFail?.();
    },
  });
}

export interface RunRequest {
  target: Target;
  variables?: { key: string; value: string; secured: boolean }[];
}

export function useRunPipeline(repo: RepoRef) {
  const client = useClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: RunRequest) => client.post<Pipeline>(`${repoPath(repo)}/pipelines`, request),
    gcTime: 0, // Finished mutations keep what was sent, which can be a secret.
    onSuccess: (pipeline) => {
      queryClient.setQueryData([...repoKey('pipeline', repo), pipeline.uuid], pipeline);
      void queryClient.invalidateQueries({ queryKey: repoKey('pipelines', repo) });
      void queryClient.invalidateQueries({ queryKey: [RECENT, repo.workspace] });
      hapticSuccess();
    },
    onError: (error) => {
      if (!mayHaveStarted(error)) return showError("Couldn't start the pipeline", explainRun(error));
      void queryClient.invalidateQueries({ queryKey: repoKey('pipelines', repo) });
      showError("Couldn't confirm the run", new Error(MAY_HAVE_STARTED_MESSAGE));
    },
  });
}

export function useStopPipeline(repo: RepoRef, uuid: string) {
  const client = useClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => client.post(`${repoPath(repo)}${path`/pipelines/${uuid}/stopPipeline`}`),
    onSuccess: () => {
      hapticSuccess();
      void queryClient.invalidateQueries({ queryKey: [...repoKey('pipeline', repo), uuid] });
      void queryClient.invalidateQueries({ queryKey: repoKey('pipelines', repo) });
    },
    onError: (error) => showError("Couldn't stop the pipeline", explain(error)),
  });
}

export function useStartStep(repo: RepoRef, uuid: string) {
  const client = useClient();
  const queryClient = useQueryClient();
  const key = [...repoKey('pipeline', repo), uuid];
  return useMutation({
    mutationFn: (step: Step) => client.post(`${repoPath(repo)}${path`/pipelines/${uuid}/steps/${step.uuid}/start`}`),
    onSuccess: (_, started) => {
      hapticSuccess();
      // Bitbucket can report "waiting" for a moment longer, which would stop the refreshing
      // that would notice the step running. Say it's on its way, and let polling confirm.
      queryClient.setQueryData<Pipeline>(key, (p) => p && { ...p, state: { name: 'IN_PROGRESS', stage: { name: 'RUNNING' } } });
      queryClient.setQueryData<Step[]>([...key, 'steps'], (steps) =>
        steps?.map((s) => (s.uuid === started.uuid ? { ...s, state: { name: 'PENDING' } } : s)),
      );
    },
    onError: (error) => showError("Couldn't start the step", explain(error)),
  });
}

/** The request that repeats a run: same definition, same commit. */
export function sameTarget({ target }: Pipeline): Target {
  const commit = target.commit && { type: 'commit', hash: target.commit.hash };
  return { ...target, commit };
}
