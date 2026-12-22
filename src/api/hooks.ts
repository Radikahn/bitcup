import {
  useInfiniteQuery,
  useQuery,
  type QueryKey,
  type UseQueryOptions,
} from '@tanstack/react-query';
import { useState } from 'react';

import { useClient } from '@/auth/session-provider';
import type { ApiError } from './errors';
import type { BitbucketClient, Page, RequestOptions } from './client';

/**
 * `useQuery` with the signed-in client and a typed error. Query keys only need to
 * identify the resource: each session has its own cache, so accounts never mix.
 */
export function useApiQuery<T>(
  key: QueryKey,
  fetcher: (client: BitbucketClient, signal: AbortSignal) => Promise<T>,
  options: Omit<UseQueryOptions<T, ApiError>, 'queryKey' | 'queryFn'> = {},
) {
  const client = useClient();
  return useQuery<T, ApiError>({ ...options, queryKey: key, queryFn: ({ signal }) => fetcher(client, signal) });
}

/**
 * For forms whose save replaces the whole object. Waits for the server's copy instead of starting from
 * a cached one, which would undo whatever someone else changed since.
 */
export function useFreshQuery<T>(...args: Parameters<typeof useApiQuery<T>>) {
  const [key, fetcher, options] = args;
  const [openedAt] = useState(Date.now);
  const query = useApiQuery<T>(key, fetcher, { ...options, refetchOnMount: 'always' });
  // Not `isFetchedAfterMount`: that is also true once loading has failed, with the old copy still there.
  return { data: query.dataUpdatedAt >= openedAt ? query.data : undefined, error: query.error, isPending: query.isPending, refetch: query.refetch };
}

/** Infinite list over any paginated endpoint. Pass the result straight to <PagedList>. */
export function usePagedQuery<T>(
  key: QueryKey,
  path: string,
  query?: RequestOptions['query'],
  options: { enabled?: boolean; refetchInterval?: number | false; staleTime?: number } = {},
) {
  const client = useClient();
  const result = useInfiniteQuery<Page<T>, ApiError, Page<T>[], QueryKey, string | null>({
    ...options,
    queryKey: query ? [...key, query] : key,
    initialPageParam: null,
    queryFn: ({ pageParam, signal }) =>
      pageParam ? client.get<Page<T>>(pageParam, { signal }) : client.get<Page<T>>(path, { query, signal }),
    // A page that has been read already would repeat its rows without end.
    getNextPageParam: ({ next }, _pages, _param, read) => (next && !read.includes(next) ? next : null),
    select: (data) => data.pages,
  });
  const items = result.data?.flatMap((page) => page.values) ?? [];
  return { ...result, items, total: result.data?.[0]?.size };
}
export type PagedResult<T> = ReturnType<typeof usePagedQuery<T>>;
