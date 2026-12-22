import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { useApiQuery, usePagedQuery } from '@/api/hooks';
import { repoCoords, type Repository } from '@/api/models';
import { and, quote } from '@/api/query-string';
import { timeAgo } from '@/lib/format';
import { links } from '@/lib/links';
import { useDebounced } from '@/lib/use-debounced';
import { Button, EmptyState, ErrorState, Loading, PagedList, Pill, Row, Screen, space, Text } from '@/ui';
import { useCurrentWorkspace, WorkspaceMenu } from '@/workspace/current-workspace';
import { useProjects } from '../hooks';

const SORTS = [
  { value: '-updated_on', label: 'Recently updated' },
  { value: '-created_on', label: 'Newest' },
  { value: 'name', label: 'Name' },
  { value: '-size', label: 'Largest' },
];
const ROLES = [
  { value: '', label: 'Any role' },
  { value: 'member', label: 'I can read' },
  { value: 'contributor', label: 'I can write' },
  { value: 'admin', label: 'I administer' },
];

export interface RepositoryFilters {
  search: string;
  project: string;
  language: string;
}
export const repositoryQuery = ({ search, project, language }: RepositoryFilters) =>
  and(
    !!search && `(name ~ ${quote(search)} OR slug ~ ${quote(search)})`,
    !!project && `project.key = ${quote(project)}`,
    !!language && `language = ${quote(language)}`,
  );

export function RepositoryListScreen() {
  const { workspace, query, workspaces } = useCurrentWorkspace();
  if (workspace) return <RepositoryList key={workspace} workspace={workspace} />;
  return (
    <Screen onRefresh={query.refetch}>
      {query.error ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : query.data && !workspaces.length ? (
        <EmptyState title="No workspaces" message="This account doesn't belong to a workspace yet." icon="workspace" />
      ) : (
        <Loading />
      )}
    </Screen>
  );
}

function RepositoryList({ workspace }: { workspace: string }) {
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState(SORTS[0].value);
  const [role, setRole] = useState('');
  const [project, setProject] = useState('');
  const [language, setLanguage] = useState('');
  const term = useDebounced(search.trim());

  const repos = usePagedQuery<Repository>(['repositories', workspace], path`/repositories/${workspace}`, {
    q: repositoryQuery({ search: term, project, language }),
    role,
    sort,
    pagelen: 30,
  });
  const projects = useProjects(workspace);
  // There is no list of languages to ask for, so collect the ones in use.
  const languages = useApiQuery(['repositories', workspace, 'languages'], async (client, signal) => {
    const all = await client.getAll<Pick<Repository, 'language'>>(path`/repositories/${workspace}`, {
      query: { pagelen: 100, fields: 'values.language,next' },
      signal,
    });
    return [...new Set(all.map((r) => r.language).filter((l): l is string => !!l))].sort();
  });

  const active = [
    ROLES.find((r) => r.value && r.value === role)?.label,
    project && `Project ${project}`,
    language,
  ].filter(Boolean);
  const clear = () => {
    setRole('');
    setProject('');
    setLanguage('');
  };

  return (
    <>
      <WorkspaceMenu />
      <Stack.SearchBar
        placeholder="Search repositories"
        autoCapitalize="none"
        onChangeText={(e) => setSearch(e.nativeEvent.text)}
        onCancelButtonPress={() => setSearch('')}
      />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="line.3.horizontal.decrease" accessibilityLabel="Sort and filter">
          <Stack.Toolbar.Menu title="Sort">
            {SORTS.map((s) => (
              <Stack.Toolbar.MenuAction key={s.value} isOn={sort === s.value} onPress={() => setSort(s.value)}>
                {s.label}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.Menu title="My role">
            {ROLES.map((r) => (
              <Stack.Toolbar.MenuAction key={r.value} isOn={role === r.value} onPress={() => setRole(r.value)}>
                {r.label}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.Menu title="Project">
            <Stack.Toolbar.MenuAction isOn={!project} onPress={() => setProject('')}>
              Any project
            </Stack.Toolbar.MenuAction>
            {(projects.data ?? []).map((p) => (
              <Stack.Toolbar.MenuAction key={p.key} isOn={project === p.key} onPress={() => setProject(p.key)}>
                {p.name}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.Menu title="Language">
            <Stack.Toolbar.MenuAction isOn={!language} onPress={() => setLanguage('')}>
              Any language
            </Stack.Toolbar.MenuAction>
            {(languages.data ?? []).map((l) => (
              <Stack.Toolbar.MenuAction key={l} isOn={language === l} onPress={() => setLanguage(l)}>
                {l}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
        </Stack.Toolbar.Menu>
        <Stack.Toolbar.Button icon="plus" accessibilityLabel="New repository" onPress={() => router.push(links.newRepo(workspace))} />
      </Stack.Toolbar>
      <PagedList
        result={repos}
        keyboardDismissMode="on-drag"
        keyExtractor={(r) => r.uuid}
        empty={
          term || active.length
            ? { title: 'No matches', message: 'Try a different search or filter.', icon: 'search' }
            : { title: 'No repositories', message: `Create the first one in ${workspace}.`, icon: 'repository' }
        }
        ListHeaderComponent={
          active.length ? (
            <View style={styles.filters}>
              <Text variant="caption" color="textMuted" style={styles.flex}>
                Filtered by {active.join(', ')}
              </Text>
              <Button kind="plain" title="Clear filters" onPress={clear} />
            </View>
          ) : null
        }
        renderItem={(r) => (
          <Row
            title={r.name}
            subtitle={r.description}
            leading="repository"
            trailing={timeAgo(r.updated_on)}
            href={links.repo(repoCoords(r))}>
            {!r.is_private ? <Pill label="Public" tone="info" /> : null}
          </Row>
        )}
      />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  filters: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg },
});
