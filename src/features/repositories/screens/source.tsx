import { router, Stack } from 'expo-router';
import { Fragment, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { usePagedQuery } from '@/api/hooks';
import type { TreeEntry } from '@/api/models';
import { fileSize } from '@/lib/format';
import { links, type RepoRef } from '@/lib/links';
import { Button, ErrorState, Icon, PagedList, Row, Screen, space, Text } from '@/ui';
import { directoryPath, repoKey } from '../api';
import { RefPicker } from '../components/ref-picker';
import { basename, dirname } from '../files';
import { useRepoRoute, useResolvedRef } from '../hooks';

const ATTRIBUTE_LABELS: Record<string, string> = {
  link: 'Symlink',
  subrepository: 'Submodule',
  lfs: 'Git LFS',
  executable: 'Executable',
  binary: 'Binary',
};

/** Folders first, then files, each by name. */
export const sortEntries = (entries: TreeEntry[]) =>
  [...entries].sort(
    (a, b) => Number(a.type !== 'commit_directory') - Number(b.type !== 'commit_directory') || basename(a.path).localeCompare(basename(b.path)),
  );

export function SourceScreen() {
  const { id, params } = useRepoRoute<'ref' | 'path'>();
  const directory = params.path ?? '';
  const resolved = useResolvedRef(id, params.ref);
  const hash = resolved.data?.hash;
  const tree = usePagedQuery<TreeEntry>(
    [...repoKey(id), 'tree', hash, directory],
    hash ? directoryPath(id, hash, directory) : '',
    { pagelen: 100 },
    { enabled: !!hash },
  );
  const [refreshing, setRefreshing] = useState(false);

  const header = (
    <View style={styles.header}>
      <View style={styles.toolbar}>
        <RefPicker repo={id} value={resolved.name} onSelect={(ref) => router.setParams({ ref })} />
        {resolved.data?.kind === 'branch' ? (
          <Button
            kind="plain"
            title="New file"
            icon="add"
            onPress={() =>
              router.push({
                pathname: '/repo/[workspace]/[repo]/edit-file',
                params: { ...id, ref: resolved.data!.name, dir: directory },
              })
            }
          />
        ) : null}
      </View>
      <Breadcrumbs id={id} gitRef={params.ref} path={directory} />
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ title: directory ? basename(directory) : id.repo }} />
      {resolved.error ? (
        <Screen onRefresh={resolved.refetch}>
          {header}
          <ErrorState error={resolved.error} onRetry={() => void resolved.refetch()} />
        </Screen>
      ) : (
        <PagedList
          result={{
            ...tree,
            items: sortEntries(tree.items),
            isRefetching: refreshing,
            // The branch may have moved, so look it up again before reading the folder.
            refetch: async (...args) => {
              setRefreshing(true);
              await resolved.refetch();
              setRefreshing(false);
              return tree.refetch(...args);
            },
          }}
          ListHeaderComponent={header}
          keyExtractor={(e) => e.path}
          empty={{ title: 'Empty folder', icon: 'folder' }}
          renderItem={(entry) => <Entry id={id} gitRef={params.ref} entry={entry} />}
        />
      )}
    </>
  );
}

function Entry({ id, gitRef, entry }: { id: RepoRef; gitRef: string | undefined; entry: TreeEntry }) {
  const name = basename(entry.path);
  if (entry.type === 'commit_directory') {
    return (
      <Row
        title={name}
        leading="folder"
        onPress={() => router.push(links.source(id, gitRef, entry.path))}
        accessibilityLabel={`Folder ${name}`}
        trailing={<Icon name="chevron" size={13} />}
      />
    );
  }
  const notes = (entry.attributes ?? []).map((a) => ATTRIBUTE_LABELS[a]).filter(Boolean);
  return (
    <Row
      title={name}
      subtitle={notes.join(' · ')}
      leading="file"
      trailing={entry.size === undefined ? undefined : fileSize(entry.size)}
      href={links.file(id, entry.path, gitRef)}
    />
  );
}

function Breadcrumbs({ id, gitRef, path }: { id: RepoRef; gitRef: string | undefined; path: string }) {
  const crumbs: { label: string; path: string }[] = [{ label: id.repo, path: '' }];
  for (let at = path; at; at = dirname(at)) crumbs.splice(1, 0, { label: basename(at), path: at });
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.crumbs} accessibilityLabel="Path">
      {crumbs.map((crumb, i) => {
        const last = i === crumbs.length - 1;
        return (
          <Fragment key={crumb.path}>
            {i > 0 ? <Text color="textMuted">/</Text> : null}
            <Pressable
              accessibilityRole={last ? 'text' : 'link'}
              accessibilityLabel={last ? `${crumb.label}, current folder` : `Go to ${crumb.label}`}
              disabled={last}
              onPress={() => router.push(links.source(id, gitRef, crumb.path))}
              style={styles.crumb}>
              <Text variant="label" color={last ? 'text' : 'accent'}>
                {crumb.label}
              </Text>
            </Pressable>
          </Fragment>
        );
      })}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  header: { paddingHorizontal: space.lg, paddingTop: space.sm, gap: space.xs },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  crumbs: { alignItems: 'center', gap: space.xs },
  crumb: { minHeight: 44, minWidth: 32, justifyContent: 'center' },
});
