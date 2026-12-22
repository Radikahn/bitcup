import { useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { useApiQuery } from '@/api/hooks';
import type { Project, Repository } from '@/api/models';
import { path } from '@/api/client';
import type { RepoRef } from '@/lib/links';
import { useQueryParams } from '@/lib/query-params';
import { hapticSuccess, showError } from '@/ui';
import { repoKey, repoPath, resolveRef } from './api';

/** The repository named by the current route, plus the route's query params. */
export function useRepoRoute<P extends string = never>() {
  const { workspace, repo } = useLocalSearchParams<{ workspace: string; repo: string }>();
  return { id: { workspace, repo } satisfies RepoRef, params: useQueryParams<P>() };
}

export const useRepository = (r: RepoRef) =>
  useApiQuery(repoKey(r), (client, signal) => client.get<Repository>(repoPath(r), { signal }));

/** Resolves `ref`, or the main branch when the URL doesn't name one. */
export function useResolvedRef(r: RepoRef, ref: string | undefined) {
  const repository = useRepository(r);
  const name = ref || repository.data?.mainbranch?.name;
  const resolved = useApiQuery([...repoKey(r), 'ref', name], (client, signal) => resolveRef(client, r, name!, signal), {
    enabled: !!name,
  });
  return {
    name,
    data: resolved.data,
    error: resolved.error ?? (name ? null : repository.error),
    refetch: async () => {
      await (name ? resolved.refetch() : repository.refetch());
    },
  };
}

export const useProjects = (workspace: string | undefined) =>
  useApiQuery(
    ['projects', workspace],
    (client, signal) => client.getAll<Project>(path`/workspaces/${workspace!}/projects`, { query: { pagelen: 100 }, signal }),
    { enabled: !!workspace },
  );

/** Call after anything that changes a repository's contents, refs or settings. */
export function useInvalidateRepository(r: RepoRef) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: repoKey(r) }),
      queryClient.invalidateQueries({ queryKey: ['repositories'] }),
      // A commit to a branch moves its pull requests too, and one may be open further down the stack.
      queryClient.invalidateQueries({ queryKey: ['pull-request', r.workspace, r.repo] }),
      queryClient.invalidateQueries({ queryKey: ['pull-request-draft', r.workspace, r.repo] }),
    ]);
}

/** Copies text and remembers which button did it for long enough to say "Copied". */
export function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async (key: string, text: string) => {
    try {
      await Clipboard.setStringAsync(text);
      hapticSuccess();
      setCopied(key);
    } catch (error) {
      showError("Couldn't copy", error);
    }
  };
  return { copied, copy };
}
