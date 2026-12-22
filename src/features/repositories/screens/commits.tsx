import { router, Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { usePagedQuery } from '@/api/hooks';
import type { Commit } from '@/api/models';
import { Button, ErrorState, PagedList, Screen, space } from '@/ui';
import { repoKey, repoPath } from '../api';
import { CommitRow } from '../components/commit-row';
import { RefPicker } from '../components/ref-picker';
import { useRepoRoute, useResolvedRef } from '../hooks';

export function CommitsScreen() {
  const { id, params } = useRepoRoute<'ref'>();
  const resolved = useResolvedRef(id, params.ref);
  const hash = resolved.data?.hash;
  const commits = usePagedQuery<Commit>([...repoKey(id), 'commits', hash], `${repoPath(id)}/commits/${hash}`, { pagelen: 30 }, { enabled: !!hash });

  const header = (
    <View style={styles.header}>
      <RefPicker repo={id} value={resolved.name} onSelect={(ref) => router.setParams({ ref })} />
      <Button
        kind="plain"
        title="Compare"
        icon="merge"
        onPress={() => router.push({ pathname: '/repo/[workspace]/[repo]/compare', params: { ...id, to: resolved.name ?? '' } })}
      />
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ title: 'Commits' }} />
      {resolved.error ? (
        <Screen onRefresh={resolved.refetch}>
          {header}
          <ErrorState error={resolved.error} onRetry={() => void resolved.refetch()} />
        </Screen>
      ) : (
        <PagedList
          result={{
            ...commits,
            refetch: async (...args) => {
              await resolved.refetch();
              return commits.refetch(...args);
            },
          }}
          ListHeaderComponent={header}
          keyExtractor={(c) => c.hash}
          empty={{ title: 'No commits', icon: 'commit' }}
          renderItem={(commit) => <CommitRow repo={id} commit={commit} />}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
  },
});
