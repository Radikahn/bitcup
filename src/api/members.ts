import { useEffect } from 'react';

import { path } from './client';
import { usePagedQuery } from './hooks';
import type { Account, Workspace } from './models';

export interface Membership {
  user: Account;
  workspace?: Workspace;
}

/**
 * A workspace's members. Bitbucket can't search or sort them by name, so anything that does needs
 * `all`, which keeps going until every page is loaded.
 */
export function useMembers(workspace: string, { all = false } = {}) {
  const members = usePagedQuery<Membership>(['members', workspace], path`/workspaces/${workspace}/members`, { pagelen: 100 }, { staleTime: 10 * 60_000 });
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = members;
  useEffect(() => {
    if (all && hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [all, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);
  return members;
}
