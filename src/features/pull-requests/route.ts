import { useLocalSearchParams } from 'expo-router';

import type { RepoCoords } from './queries';
import type { PullRequestRef } from './types';

export function useRepoRoute(): RepoCoords {
  const { workspace, repo } = useLocalSearchParams<{ workspace: string; repo: string }>();
  return { workspace, repo };
}
export function usePullRequestRoute(): PullRequestRef {
  const { id } = useLocalSearchParams<{ id: string }>();
  return { ...useRepoRoute(), id: Number(id) };
}
/** Screens inside this feature that nothing else links to. */
export const screenHref = ({ workspace, repo, id }: PullRequestRef, screen: 'merge' | 'edit' | 'commits' | 'activity' | 'conflicts') => ({
  pathname: `/repo/[workspace]/[repo]/pull-requests/[id]/${screen}` as const,
  params: { workspace, repo, id: String(id) },
});

/** Names an unsent comment, so closing the screen or sheet it is in doesn't lose it. */
export const draftKeyFor = ({ workspace, repo, id }: PullRequestRef) => `pr-${workspace}/${repo}-${id}`;
