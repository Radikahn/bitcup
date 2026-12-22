import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { usePagedQuery, type PagedResult } from '@/api/hooks';
import type { Account } from '@/api/models';
import { Avatar, Button, IconButton, InlineError, Loading, PagedList, Row, space, Text, TextField, useColors, type IconName } from '@/ui';
import { isRoleDenied, NeedsAdmin } from './gate';
import { isPrivateKey, PRIVATE_KEY_WARNING } from './public-keys';
import type { Scope } from './scope';

/** PagedList that explains a role-based refusal instead of showing it as an error. */
export function AdminList<T>({
  scope,
  result,
  header,
  renderItem,
  keyExtractor,
  empty,
}: {
  scope?: Scope;
  result: PagedResult<T>;
  header?: React.ReactNode;
  renderItem: (item: T) => React.ReactElement;
  keyExtractor: (item: T) => string;
  empty: { title: string; message?: string; icon?: IconName };
}) {
  if (scope && isRoleDenied(result.error)) return <NeedsAdmin scope={scope} />;
  return (
    <PagedList
      result={result}
      renderItem={renderItem}
      keyExtractor={keyExtractor}
      empty={empty}
      keyboardShouldPersistTaps="handled"
      ListHeaderComponent={header ? <View style={styles.header}>{header}</View> : undefined}
    />
  );
}

/** Puts a delete button beside a row. VoiceOver treats a row as one element, so a button inside it can't be reached. */
export function Deletable({ label, onDelete, children }: { label: string; onDelete: () => void; children: React.ReactNode }) {
  const colors = useColors();
  return (
    <View style={[styles.deletable, { backgroundColor: colors.surface }]}>
      <View style={styles.flex}>{children}</View>
      <IconButton icon="delete" color="danger" label={label} onPress={onDelete} />
    </View>
  );
}

/** Explanatory text above a list or form. */
export function Note({ children, tone = 'textMuted' }: { children: React.ReactNode; tone?: 'textMuted' | 'warning' | 'danger' }) {
  return (
    <Text variant="caption" color={tone}>
      {children}
    </Text>
  );
}

export function useMembers(workspace: string) {
  return usePagedQuery<{ user: Account }>(['workspace-members', workspace], path`/workspaces/${workspace}/members`, { pagelen: 50 });
}

/** Full-screen list of workspace members, for choosing one. */
export function MemberList({
  workspace,
  header,
  onPick,
  taken = [],
}: {
  workspace: string;
  header?: React.ReactNode;
  onPick: (user: Account) => void;
  /** Uuids that can't be chosen again. */
  taken?: string[];
}) {
  const members = useMembers(workspace);
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const items = members.items.filter((m) => m.user.display_name.toLowerCase().includes(needle) && !taken.includes(m.user.uuid));
  return (
    <AdminList
      result={{ ...members, items }}
      keyExtractor={(m) => m.user.uuid}
      empty={{ title: needle ? 'No one matches' : 'No one left to add', icon: 'people' }}
      header={
        <>
          {header}
          <TextField label="Search people" value={search} onChangeText={setSearch} autoCorrect={false} />
          {members.hasNextPage ? <Button kind="plain" title="Load more people" onPress={() => void members.fetchNextPage()} loading={members.isFetchingNextPage} /> : null}
        </>
      }
      renderItem={({ user }) => <Row title={user.display_name} leading={<Avatar account={user} />} onPress={() => onPick(user)} />}
    />
  );
}

/** "Load more" and failures for a paged query shown inside a form. */
export function More<T>({ result }: { result: PagedResult<T> }) {
  if (result.isPending) return <Loading />;
  if (result.isError) return <InlineError error={result.error} onRetry={() => void result.refetch()} />;
  return result.hasNextPage ? <Button kind="plain" title="Load more" onPress={() => void result.fetchNextPage()} loading={result.isFetchingNextPage} /> : null;
}

/**
 * State for a field that must never hold a private key. A pasted one is dropped before it
 * reaches state, with a loud warning.
 */
export function useGuardedText(initial = '') {
  const [value, setValue] = useState(initial);
  const [rejected, setRejected] = useState(false);
  const onChangeText = (text: string) => {
    if (isPrivateKey(text)) {
      setValue('');
      setRejected(true);
      Alert.alert(PRIVATE_KEY_WARNING.title, PRIVATE_KEY_WARNING.message);
    } else {
      setValue(text);
      setRejected(false);
    }
  };
  return { value, onChangeText, error: rejected ? PRIVATE_KEY_WARNING.message : undefined };
}

export const formStyles = StyleSheet.create({ fields: { gap: space.lg } });
const styles = StyleSheet.create({
  header: { padding: space.lg, gap: space.md },
  deletable: { flexDirection: 'row', alignItems: 'center', paddingRight: space.lg },
  flex: { flex: 1 },
});
