import { Stack } from 'expo-router';

import { usePagedQuery } from '@/api/hooks';
import type { Account } from '@/api/models';
import { links } from '@/lib/links';
import { Avatar, PagedList, Row } from '@/ui';
import { repoKey, repoPath } from '../api';
import { useRepoRoute } from '../hooks';

export function WatchersScreen() {
  const { id } = useRepoRoute();
  const watchers = usePagedQuery<Account>([...repoKey(id), 'watchers'], `${repoPath(id)}/watchers`, { pagelen: 50 });
  return (
    <>
      <Stack.Screen options={{ title: 'Watchers' }} />
      <PagedList
        result={watchers}
        keyExtractor={(a) => a.uuid}
        empty={{ title: 'No watchers', icon: 'people' }}
        renderItem={(a) => <Row title={a.display_name} leading={<Avatar account={a} />} href={links.user(id.workspace, a.uuid)} />}
      />
    </>
  );
}
