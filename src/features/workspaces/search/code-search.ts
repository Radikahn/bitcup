import { useInfiniteQuery, type QueryKey } from '@tanstack/react-query';

import { path, type BitbucketClient } from '@/api/client';
import type { ApiError } from '@/api/errors';
import { useClient } from '@/auth/session-provider';

export interface CodeSearchFilters {
  repository: string;
  path: string;
  language: string;
}
export const NO_FILTERS: CodeSearchFilters = { repository: '', path: '', language: '' };

export interface MatchedChunk {
  source_code: string;
  line_range: { start: number; end: number };
  matched_line_numbers: number[];
  /** [line, start column, end column]; columns start at 0 and the end is exclusive. */
  matched_ranges: [number, number, number][];
}
export interface MatchedFile {
  path: string;
  name: string;
  language: string | null;
  url: string;
  repositoryId: string;
  /** Commit hash the match was found in. */
  version: string;
  branch_or_tag_name?: string;
  matched_chunks: MatchedChunk[];
}
export interface CodeSearchRepository {
  id?: string;
  url: string;
  host?: string;
  ns?: string;
  name: string;
}
export interface CodeSearchResponse {
  id: string;
  repositories: CodeSearchRepository[];
  matched_files: MatchedFile[];
  pagination: { has_more: boolean; next_cursor?: string };
  metadata?: { total_count?: number; empty_result_cause?: { reason: string; message?: string } };
}

type Filter = { attribute: string; eq: string } | { attribute: string; wildcard: string } | { and: Filter[] };

export function buildFilters({ repository, path: filePath, language }: CodeSearchFilters): Filter | undefined {
  const match = (attribute: string, value: string): Filter =>
    /[*?]/.test(value) ? { attribute, wildcard: value } : { attribute, eq: value };
  const used = [
    repository.trim() && match('repository', repository.trim()),
    filePath.trim() && match('path', filePath.trim()),
    language.trim() && ({ attribute: 'language', eq: language.trim() } as Filter),
  ].filter((f): f is Filter => !!f);
  return used.length > 1 ? { and: used } : used[0];
}

interface Cursor {
  requestId: string;
  cursor: string;
}

export function searchCode(
  client: BitbucketClient,
  workspace: string,
  term: string,
  filters: CodeSearchFilters,
  next?: Cursor,
  signal?: AbortSignal,
) {
  return client.post<CodeSearchResponse>(
    path`/workspaces/${workspace}/codesearch`,
    {
      // Term and filters must be identical on every page, or Bitbucket answers 400.
      query: { search_term: term, filters: buildFilters(filters) },
      config: { max_results: 20 },
      ...(next && { request_id: next.requestId, pagination: { next_cursor: next.cursor } }),
    },
    { signal },
  );
}

/** The repository slug a matched file belongs to. */
export function repositorySlug(file: MatchedFile, repositories: CodeSearchRepository[]): string | undefined {
  const match =
    repositories.find((r) => r.id === file.repositoryId) ??
    repositories.find((r) => file.url.startsWith(`${r.url.replace(/\/$/, '')}/`)) ??
    (repositories.length === 1 ? repositories[0] : undefined);
  return match?.name.split('/').pop();
}

export interface CodeMatch extends MatchedFile {
  repo: string | undefined;
}

interface CodePage {
  values: CodeMatch[];
  total?: number;
  emptyCause?: { reason: string; message?: string };
}

export function useCodeSearch(workspace: string, term: string, filters: CodeSearchFilters) {
  const client = useClient();
  // Pages are reshaped to Bitbucket's usual ones so <PagedList> can show them.
  const result = useInfiniteQuery<CodeSearchResponse, ApiError, CodePage[], QueryKey, Cursor | null>({
    queryKey: ['code-search', workspace, term, filters],
    enabled: term.length > 1,
    retry: false,
    initialPageParam: null,
    queryFn: ({ pageParam, signal }) => searchCode(client, workspace, term, filters, pageParam ?? undefined, signal),
    getNextPageParam: (last) =>
      last.pagination.has_more && last.pagination.next_cursor ? { requestId: last.id, cursor: last.pagination.next_cursor } : null,
    select: (data) =>
      data.pages.map((page) => ({
        values: page.matched_files.map((file) => ({ ...file, repo: repositorySlug(file, page.repositories) })),
        total: page.metadata?.total_count,
        emptyCause: page.metadata?.empty_result_cause,
      })),
  });
  return {
    ...result,
    items: result.data?.flatMap((page) => page.values) ?? [],
    // Only the first page's count and cause are meaningful.
    total: result.data?.[0]?.total,
    emptyCause: result.data?.[0]?.emptyCause,
  };
}
