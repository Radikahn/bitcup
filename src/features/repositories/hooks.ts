import { useQueryClient } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';

import { useApiQuery } from '@/api/hooks';
import type { Project, Repository } from '@/api/models';
import { path } from '@/api/client';
import type { RepoRef } from '@/lib/links';
import { hapticSuccess, showError } from '@/ui';
import { repoKey, repoPath, resolveRef } from './api';

/** The repository named by the current route, plus the route's query params. */
export function useRepoRoute<P extends string = never>() {
  const params = useLocalSearchParams<Record<'workspace' | 'repo' | P, string>>() as Record<'workspace' | 'repo', string> &
    Partial<Record<P, string>>;
  return { id: { workspace: params.workspace, repo: params.repo } satisfies RepoRef, params };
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
    ]);
}

export function useDebounced<T>(value: T, ms = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return debounced;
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
