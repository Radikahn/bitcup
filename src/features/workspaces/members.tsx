import { Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { useApiQuery, usePagedQuery } from '@/api/hooks';
import { useMembers } from '@/api/members';
import type { Account, PullRequest } from '@/api/models';
import { PullRequestRow } from '@/features/pull-requests';
import { links } from '@/lib/links';
import { Avatar, PagedList, Row, space, Text } from '@/ui';

export function MemberList() {
  const { workspace } = useLocalSearchParams<{ workspace: string }>();
  const result = useMembers(workspace);
  return (
    <>
      <Stack.Screen options={{ title: 'Members' }} />
      <PagedList
        result={result}
        keyExtractor={(m) => m.user.uuid}
        renderItem={({ user }) => (
          <Row
            leading={<Avatar account={user} />}
            title={user.display_name}
            subtitle={user.nickname === user.display_name ? undefined : user.nickname}
            href={links.user(workspace, user.uuid)}
          />
        )}
        empty={{ icon: 'people', title: 'No members' }}
      />
    </>
  );
}

export function MemberProfile() {
  const { workspace, id } = useLocalSearchParams<{ workspace: string; id: string }>();
  const user = useApiQuery(['user', id], (client, signal) => client.get<Account>(path`/users/${id}`, { signal }));
  const pulls = usePagedQuery<PullRequest>(
    ['pull-requests', workspace, 'by', id],
    path`/workspaces/${workspace}/pullrequests/${id}`,
    { state: 'OPEN', sort: '-updated_on', fields: '+values.participants' },
  );
  const account = user.data;
  return (
    <>
      <Stack.Screen options={{ title: account?.display_name ?? 'Member' }} />
      <PagedList
        result={pulls}
        keyExtractor={(pr) => `${pr.destination.repository?.full_name}#${pr.id}`}
        renderItem={(pr) => <PullRequestRow pr={pr} showRepo />}
        ListHeaderComponent={
          <View style={styles.header}>
            {account ? (
              <View style={styles.identity}>
                <Avatar account={account} size={64} />
                <View style={styles.flex}>
                  <Text variant="title">{account.display_name}</Text>
                  {account.nickname ? <Text color="textMuted">{account.nickname}</Text> : null}
                </View>
              </View>
            ) : user.error ? (
              <Row leading="error" title={user.error.message} subtitle="Tap to try again" onPress={() => void user.refetch()} />
            ) : null}
            <Text variant="heading" accessibilityRole="header">
              Open pull requests
            </Text>
          </View>
        }
        empty={{ icon: 'pullRequest', title: 'No open pull requests', message: `None in ${workspace}.` }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { padding: space.lg, gap: space.lg },
  identity: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
});
