import { router } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { PagedResult } from '@/api/hooks';
import type { PullRequest, PullRequestState } from '@/api/models';
import { useQueryParams } from '@/lib/query-params';
import { ChipPicker, ErrorState, PagedList, Screen, space, Text } from '@/ui';
import { useCurrentWorkspace, WorkspaceMenu } from '@/workspace/current-workspace';
import { PullRequestRow } from '../components/pull-request-row';
import { useMyPullRequests, usePullRequestsToReview } from '../queries';
import { coverage } from '../to-review';

type Scope = 'review' | 'mine';
const SCOPES: { value: Scope; label: string }[] = [
  { value: 'review', label: 'To review' },
  { value: 'mine', label: 'Created by me' },
];
export const STATES: { value: PullRequestState; label: string }[] = [
  { value: 'OPEN', label: 'Open' },
  { value: 'MERGED', label: 'Merged' },
  { value: 'DECLINED', label: 'Declined' },
  { value: 'SUPERSEDED', label: 'Superseded' },
];

export function MyPullRequests() {
  const { workspace, query } = useCurrentWorkspace();
  // In the address, so that Home can open either list even when this tab is already loaded.
  const { show } = useQueryParams<'show'>();
  const scope: Scope = show === 'mine' ? 'mine' : 'review';
  const [state, setState] = useState<PullRequestState>('OPEN');
  const mine = useMyPullRequests(workspace, state);
  const toReview = usePullRequestsToReview(workspace);

  if (query.isError && !workspace) {
    return (
      <Screen>
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </Screen>
    );
  }
  // "To review" arrives in one piece, so it is a paged list with a single page.
  const review = { ...toReview, items: toReview.data?.pullRequests ?? [], hasNextPage: false, isFetchingNextPage: false, isFetchNextPageError: false };
  const result = scope === 'mine' ? mine : (review as unknown as PagedResult<PullRequest>);
  const empty =
    scope === 'review'
      ? { title: 'Nothing to review', message: 'Pull requests that need your review will show up here.', icon: 'approve' as const }
      : { title: `No ${state.toLowerCase()} pull requests`, icon: 'pullRequest' as const };
  return (
    <>
      <WorkspaceMenu />
      <PagedList
        result={result}
        keyExtractor={(pr) => `${pr.destination.repository?.full_name}#${pr.id}`}
        empty={empty}
        ListHeaderComponent={
          <View style={styles.header}>
            <ChipPicker label="Show" options={SCOPES} value={scope} onChange={(next) => router.setParams({ show: next })} />
            {scope === 'mine' ? <ChipPicker label="State" options={STATES} value={state} onChange={setState} /> : null}
            {scope === 'review' && toReview.data ? (
              <Text variant="caption" color="textMuted">
                {coverage(toReview.data)}
              </Text>
            ) : null}
          </View>
        }
        renderItem={(pr) => <PullRequestRow pr={pr} showRepo />}
      />
    </>
  );
}
const styles = StyleSheet.create({ header: { gap: space.md, padding: space.lg } });
