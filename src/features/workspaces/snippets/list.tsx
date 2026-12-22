import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { usePagedQuery } from '@/api/hooks';
import { useSession } from '@/auth/session-provider';
import { timeAgo } from '@/lib/format';
import { links } from '@/lib/links';
import { Button, ChipPicker, PagedList, Pill, Row, space } from '@/ui';
import type { Snippet } from './api';
import { stillLooking } from '../api';
import { routes } from '../routes';

type Owner = 'mine' | 'shared';

export function SnippetList() {
  const { workspace } = useLocalSearchParams<{ workspace: string }>();
  const me = useSession().user.uuid;
  const [owner, setOwner] = useState<Owner>('mine');
  const result = usePagedQuery<Snippet>(['snippets', workspace], path`/snippets/${workspace}`, { fields: '+values.creator', pagelen: 50 });
  // Bitbucket ignores `q` here, so ownership is filtered as pages arrive.
  // On a Free plan the list holds one value: a sentence, not a snippet.
  const excluded = result.items.some((s) => typeof s === 'string');
  const items = (excluded ? [] : result.items)
    .filter((s) => (s.creator?.uuid === me) === (owner === 'mine'))
    .sort((a, b) => b.updated_on.localeCompare(a.updated_on));
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = result;
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);

  return (
    <>
      <Stack.Screen options={{ title: 'Snippets' }} />
      <PagedList
        result={stillLooking(result, items)}
        keyExtractor={(s) => s.id}
        ListHeaderComponent={
          excluded ? null : <View style={styles.header}>
            <ChipPicker<Owner>
              label="Show"
              options={[
                { value: 'mine', label: 'Mine' },
                { value: 'shared', label: 'Shared with me' },
              ]}
              value={owner}
              onChange={setOwner}
            />
            <Button kind="secondary" icon="add" title="New snippet" onPress={() => router.push(routes.newSnippet(workspace))} />
          </View>
        }
        renderItem={(snippet) => (
          <Row
            leading="snippet"
            title={snippet.title || 'Untitled snippet'}
            subtitle={[owner === 'shared' && snippet.creator?.display_name, timeAgo(snippet.updated_on)].filter(Boolean).join(' · ')}
            trailing={<Visibility isPrivate={snippet.is_private} />}
            href={links.snippet(workspace, snippet.id)}
          />
        )}
        empty={
          excluded
            ? { icon: 'snippet', title: 'Snippets need a paid plan', message: "This workspace's Bitbucket plan doesn't include them." }
            : owner === 'mine'
            ? { icon: 'snippet', title: 'No snippets of yours', message: 'Snippets are small files you can share.' }
            : { icon: 'snippet', title: 'Nothing shared yet' }
        }
      />
    </>
  );
}

export function Visibility({ isPrivate }: { isPrivate: boolean }) {
  return isPrivate ? <Pill label="Private" icon="lock" /> : <Pill label="Public" tone="warning" />;
}

const styles = StyleSheet.create({ header: { padding: space.lg, gap: space.md } });
