import { Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { usePagedQuery } from '@/api/hooks';
import { fileSize, plural, timeAgo } from '@/lib/format';
import { Button, confirm, PagedList, space, Text } from '@/ui';
import { ActionRow } from '../action-row';
import { useChange } from '../actions';
import { repoKey, repoPath, usePatchList, useRepoRef } from '../api';
import type { Cache } from '../types';

export function CachesScreen() {
  const repo = useRepoRef();
  const key = repoKey('caches', repo);
  const url = `${repoPath(repo)}/pipelines-config/caches`;
  const caches = usePagedQuery<Cache>(key, url, { pagelen: 100 });
  const patch = usePatchList<Cache>(key);

  const remove = useChange(
    "Couldn't clear the cache",
    (client, uuid: string) => client.delete(`${url}${path`/${uuid}`}`),
    (_, uuid) => patch.remove(uuid),
  );
  // The only bulk delete Bitbucket offers is by cache name.
  const clear = useChange(
    "Couldn't clear the caches",
    async (client, all: Cache[]) => {
      for (const name of new Set(all.map((c) => c.name))) {
        await client.delete(url, { query: { name } });
        // One by one, so the list is right even if a later one fails.
        all.filter((c) => c.name === name).forEach((c) => patch.remove(c.uuid));
      }
    },
    () => {},
  );

  const total = caches.items.reduce((sum, c) => sum + (c.file_size_bytes ?? 0), 0);

  const onClear = async (cache: Cache) => {
    const ok = await confirm({
      title: `Clear the ${cache.name} cache?`,
      message: 'The next build that uses it downloads everything again.',
      action: 'Clear',
      destructive: true,
    });
    if (ok) remove.mutate(cache.uuid);
  };
  const onClearAll = async () => {
    const ok = await confirm({
      title: 'Clear all caches?',
      message: 'The next builds download everything again.',
      action: 'Clear all',
      destructive: true,
    });
    if (ok) clear.mutate(caches.items);
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Caches' }} />
      <PagedList
        result={caches}
        keyExtractor={(c) => c.uuid}
        empty={{ title: 'No caches', message: 'Caches appear after a step that declares one has run.', icon: 'history' }}
        ListHeaderComponent={
          caches.items.length ? (
            <View style={styles.header}>
              <Text color="textMuted">{`${plural(caches.items.length, 'cache')}, ${fileSize(total)}`}</Text>
              <Button kind="danger" title="Clear all caches" icon="delete" loading={clear.isPending} onPress={() => void onClearAll()} />
            </View>
          ) : null
        }
        renderItem={(c) => (
          <ActionRow
            title={c.name}
            subtitle={[fileSize(c.file_size_bytes ?? 0), timeAgo(c.created_on), c.path].filter(Boolean).join(' · ')}
            label={`Clear the ${c.name} cache`}
            onPress={() => void onClear(c)}
          />
        )}
      />
    </>
  );
}

const styles = StyleSheet.create({ header: { padding: space.lg, gap: space.md } });
