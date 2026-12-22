import { FlashList } from '@shopify/flash-list';
import { Stack } from 'expo-router';
import { RefreshControl, StyleSheet, View } from 'react-native';

import { fullDate, timeAgo } from '@/lib/format';
import type { RepoRef } from '@/lib/links';
import { EmptyState, ErrorState, Icon, InlineError, Loading, MAX_CONTENT_WIDTH, radius, space, Text, useColors, type ColorToken } from '@/ui';
import { Markdown } from '@/ui/rich';
import { toTimeline, type TimelineItem } from '../activity';
import { useActivity, useComments } from '../queries';
import { usePullRequestRoute } from '../route';

/** Not a PagedList: one entry can depend on the next, so rows are built from everything loaded. */
export function PullRequestActivity() {
  const ref = usePullRequestRoute();
  const colors = useColors();
  const activity = useActivity(ref);
  const comments = useComments(ref);
  const items = toTimeline(activity.items, activity.hasNextPage, comments.data);
  const retry = () => void (activity.isFetchNextPageError ? activity.fetchNextPage() : activity.refetch());
  return (
    <>
      <Stack.Screen options={{ title: 'Activity' }} />
      <FlashList
        data={items}
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
        keyExtractor={(item) => item.key}
        renderItem={({ item }) => <Entry item={item} repo={ref} />}
        onEndReached={() => {
          if (activity.hasNextPage && !activity.isFetchingNextPage && !activity.isFetchNextPageError) void activity.fetchNextPage();
        }}
        refreshControl={<RefreshControl refreshing={activity.isRefetching && !activity.isFetchingNextPage} onRefresh={() => void activity.refetch()} />}
        ListEmptyComponent={activity.isPending ? <Loading /> : activity.isError ? <ErrorState error={activity.error} onRetry={retry} /> : <EmptyState title="No activity" icon="history" />}
        ListFooterComponent={activity.isFetchingNextPage ? <Loading /> : activity.isError && items.length ? <InlineError error={activity.error} onRetry={retry} /> : null}
      />
    </>
  );
}

const colorOf = (item: TimelineItem): ColorToken => (item.tone === 'neutral' ? 'textMuted' : item.tone);
function Entry({ item, repo }: { item: TimelineItem; repo: RepoRef }) {
  const colors = useColors();
  const name = item.who?.display_name ?? 'Former user';
  return (
    <View accessible accessibilityLabel={`${name} ${item.what}, ${fullDate(item.date)}. ${item.quote ?? ''}`} style={styles.entry}>
      <View style={styles.icon}>
        <Icon name={item.icon} color={colorOf(item)} />
      </View>
      <View style={styles.text}>
        <Text>
          <Text style={styles.name}>{name}</Text> {item.what}
        </Text>
        {item.quote ? (
          <View style={[styles.quote, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Markdown content={item.comment?.content ?? item.quote} repo={repo} />
          </View>
        ) : null}
        <Text variant="caption" color="textMuted">
          {timeAgo(item.date)}
        </Text>
      </View>
    </View>
  );
}
const styles = StyleSheet.create({
  content: { padding: space.lg },
  entry: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center', flexDirection: 'row', gap: space.md, paddingVertical: space.md },
  icon: { paddingTop: 1 },
  text: { flex: 1, gap: space.xs },
  name: { fontWeight: '600' },
  quote: { padding: space.md, borderRadius: radius.md, borderCurve: 'continuous', borderWidth: StyleSheet.hairlineWidth },
});
