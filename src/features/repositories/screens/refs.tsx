import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Page } from '@/api/client';
import { useApiQuery, usePagedQuery } from '@/api/hooks';
import type { Branch, Commit, Tag } from '@/api/models';
import { ApiError } from '@/api/errors';
import { quote } from '@/api/query-string';
import { useClient } from '@/auth/session-provider';
import { firstLine, shortHash, timeAgo } from '@/lib/format';
import { links, type RepoRef } from '@/lib/links';
import { useDebounced } from '@/lib/use-debounced';
import {
  Button,
  ButtonRow,
  confirm,
  hapticSuccess,
  Icon,
  PagedList,
  Pill,
  Row,
  Screen,
  showError,
  space,
  Text,
  TextField,
} from '@/ui';
import { refPath, repoKey, repoPath, resolveRef } from '../api';
import { authorName } from '../components/commit-row';
import { RefPicker } from '../components/ref-picker';
import { Sheet } from '../components/sheet';
import { checkoutCommand } from '../files';
import { useCopy, useInvalidateRepository, useRepoRoute, useRepository } from '../hooks';

type Kind = 'branch' | 'tag';

export const BranchesScreen = () => <Refs kind="branch" />;
export const TagsScreen = () => <Refs kind="tag" />;

function Refs({ kind }: { kind: Kind }) {
  const { id, params } = useRepoRoute<'from'>();
  const repository = useRepository(id);
  const main = repository.data?.mainbranch?.name;
  const collection = kind === 'branch' ? 'branches' : 'tags';
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim());
  const [open, setOpen] = useState<string | null>(null);
  // Arriving with `from` means "make one from this commit".
  const [creating, setCreating] = useState(!!params.from);
  const { copied, copy } = useCopy();
  const invalidate = useInvalidateRepository(id);
  const client = useClient();
  const refs = usePagedQuery<Branch | Tag>([...repoKey(id), 'refs', collection, 'list'], `${repoPath(id)}/refs/${collection}`, {
    q: term ? `name ~ ${quote(term)}` : undefined,
    sort: '-target.date',
    pagelen: 25,
  });
  const mainHead = useApiQuery([...repoKey(id), 'head-hash', main], (c, signal) => resolveRef(c, id, main!, signal), {
    enabled: kind === 'branch' && !!main,
  });

  const remove = async (name: string) => {
    const ok = await confirm({
      title: `Delete ${kind} ${name}?`,
      message: kind === 'branch' ? 'Commits that are only on this branch may be lost.' : "This can't be undone.",
      action: 'Delete',
      destructive: true,
    });
    if (!ok) return;
    try {
      await client.delete(refPath(id, collection, name));
      hapticSuccess();
      setOpen(null);
      await invalidate();
    } catch (error) {
      // Bitbucket answers a restricted branch with a bare server error, so say what it might be.
      const restricted = error instanceof ApiError && error.kind === 'server' && kind === 'branch';
      showError(`Couldn't delete ${name}`, restricted ? new Error(`${error.message}. A branch restriction may protect it.`) : error);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: kind === 'branch' ? 'Branches' : 'Tags' }} />
      <Stack.SearchBar
        placeholder={`Search ${collection}`}
        autoCapitalize="none"
        onChangeText={(e) => setSearch(e.nativeEvent.text)}
        onCancelButtonPress={() => setSearch('')}
      />
      <PagedList
        result={refs}
        extraData={[open, copied, main, mainHead.data?.hash]}
        keyboardDismissMode="on-drag"
        keyExtractor={(r) => r.name}
        empty={
          term
            ? { title: 'No matches', icon: 'search' }
            : { title: `No ${collection}`, message: `Create one, or push it from a computer.`, icon: kind }
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <Button kind="secondary" title={`New ${kind}`} icon="add" onPress={() => setCreating(true)} />
          </View>
        }
        renderItem={(r) => {
          const isMain = kind === 'branch' && r.name === main;
          const expanded = open === r.name;
          return (
            <View>
              <RefRow id={id} item={r} isMain={isMain} mainHash={mainHead.data?.hash} expanded={expanded} onPress={() => setOpen(expanded ? null : r.name)} />
              {expanded ? (
                <View style={styles.actions}>
                  <ButtonRow>
                    <Button kind="secondary" title="Files" icon="code" onPress={() => router.push(links.source(id, r.name))} />
                    <Button kind="secondary" title="Commits" icon="commit" onPress={() => router.push(links.commits(id, r.name))} />
                    {isMain ? null : (
                      <Button
                        kind="secondary"
                        title="Compare"
                        icon="merge"
                        onPress={() =>
                          router.push({ pathname: '/repo/[workspace]/[repo]/compare', params: { ...id, from: main ?? '', to: r.name } })
                        }
                      />
                    )}
                    {kind === 'branch' && !isMain ? (
                      <Button kind="secondary" title="Pull request" icon="pullRequest" onPress={() => router.push(links.newPullRequest(id, r.name))} />
                    ) : null}
                    <Button
                      kind="secondary"
                      title={copied === r.name ? 'Copied' : 'Copy checkout'}
                      icon="copy"
                      onPress={() => void copy(r.name, checkoutCommand(kind, r.name))}
                    />
                    {isMain ? null : <Button kind="danger" title="Delete" icon="delete" onPress={() => void remove(r.name)} />}
                  </ButtonRow>
                </View>
              ) : null}
            </View>
          );
        }}
      />
      <Sheet visible={creating} title={`New ${kind}`} onClose={() => setCreating(false)}>
        <CreateRef
          id={id}
          kind={kind}
          initialFrom={params.from ?? main}
          onCreated={async (name) => {
            setCreating(false);
            setOpen(name);
            await invalidate();
          }}
        />
      </Sheet>
    </>
  );
}

function RefRow({
  id,
  item,
  isMain,
  mainHash,
  expanded,
  onPress,
}: {
  id: RepoRef;
  item: Branch | Tag;
  isMain: boolean;
  mainHash: string | undefined;
  expanded: boolean;
  onPress: () => void;
}) {
  const target = item.target;
  const message = item.type === 'tag' && item.message ? item.message : target.message;
  return (
    <Row
      title={item.name}
      subtitle={[firstLine(message ?? ''), [target.author && authorName(target), timeAgo(target.date), shortHash(target.hash)].filter(Boolean).join(' · ')]
        .filter(Boolean)
        .join('\n')}
      leading={item.type === 'tag' ? 'tag' : 'branch'}
      trailing={<Icon name={expanded ? 'close' : 'more'} size={16} />}
      onPress={onPress}
      accessibilityLabel={`${item.name}${isMain ? ', main branch' : ''}, ${expanded ? 'hide' : 'show'} actions`}>
      {isMain ? <Pill label="Main branch" tone="accent" /> : null}
      {item.type !== 'tag' && !isMain && mainHash ? <Divergence id={id} head={target.hash} base={mainHash} /> : null}
    </Row>
  );
}

/** How far a branch is from the main one. Hashes are in the key, so it never needs refetching. */
function Divergence({ id, head, base }: { id: RepoRef; head: string; base: string }) {
  const counts = useApiQuery(
    [...repoKey(id), 'divergence', head, base],
    async (client, signal) => {
      const count = async (include: string, exclude: string) => {
        const page = await client.get<Page<Commit>>(`${repoPath(id)}/commits`, {
          query: { include, exclude, pagelen: 100, fields: 'values.hash,next' },
          signal,
        });
        return `${page.values.length}${page.next ? '+' : ''}`;
      };
      const [ahead, behind] = await Promise.all([count(head, base), count(base, head)]);
      return { ahead, behind };
    },
    { staleTime: Infinity },
  );
  if (!counts.data) return null;
  return (
    <Text variant="caption" color="textMuted">
      {counts.data.ahead} ahead, {counts.data.behind} behind
    </Text>
  );
}

function CreateRef({
  id,
  kind,
  initialFrom,
  onCreated,
}: {
  id: RepoRef;
  kind: Kind;
  initialFrom: string | undefined;
  onCreated: (name: string) => Promise<unknown>;
}) {
  const client = useClient();
  const [name, setName] = useState('');
  const [message, setMessage] = useState('');
  const [chosen, setChosen] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const from = chosen ?? initialFrom;

  const create = async () => {
    setSaving(true);
    setError(undefined);
    try {
      const { hash } = await resolveRef(client, id, from!);
      await client.post(`${repoPath(id)}/refs/${kind === 'branch' ? 'branches' : 'tags'}`, {
        name,
        target: { hash },
        ...(kind === 'tag' && message.trim() ? { message: message.trim() } : {}),
      });
      hapticSuccess();
      await onCreated(name);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <TextField
        label={kind === 'branch' ? 'Branch name' : 'Tag name'}
        value={name}
        onChangeText={setName}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
        error={error}
      />
      <View style={styles.from}>
        <Text variant="caption" color="textMuted">
          From
        </Text>
        <RefPicker repo={id} label="From" value={from} onSelect={setChosen} />
      </View>
      {kind === 'tag' ? <TextField label="Message (optional)" value={message} onChangeText={setMessage} /> : null}
      <Button title={`Create ${kind}`} onPress={() => void create()} loading={saving} disabled={!name.trim() || !from} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: space.lg, paddingVertical: space.sm },
  actions: { paddingHorizontal: space.lg, paddingBottom: space.md },
  from: { gap: space.xs },
});
