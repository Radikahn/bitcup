import { path, type Page } from '@/api/client';
import { useApiQuery } from '@/api/hooks';
import type { Repository } from '@/api/models';

export function useRecentRepositories(workspace: string) {
  return useApiQuery(['repositories', workspace, 'recent'], async (client, signal) => {
    const page = await client.get<Page<Repository>>(path`/repositories/${workspace}`, { query: { sort: '-updated_on', pagelen: 8 }, signal });
    return page.values;
  });
}

/** A count for a tile. Only what has been read can be counted, so "25+" says there is more. */
export const countOf = (read: unknown[], more: boolean) => `${read.length.toLocaleString()}${more ? '+' : ''}`;
