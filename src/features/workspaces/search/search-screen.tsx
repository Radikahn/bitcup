import { Stack } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { SearchBarCommands } from 'react-native-screens';

import { path } from '@/api/client';
import { usePagedQuery } from '@/api/hooks';
import { repoCoords, type Project, type Repository } from '@/api/models';
import { quote } from '@/api/query-string';
import { plural } from '@/lib/format';
import { links } from '@/lib/links';
import { Avatar, Button, ChipPicker, confirm, EmptyState, ErrorState, Loading, PagedList, Row, Screen, Section, space, Text, TextField, useColors } from '@/ui';
import { useCurrentWorkspace, WorkspaceMenu } from '@/workspace/current-workspace';
import { useMembers } from '../api';
import { CodeResult } from './code-results';
import { NO_FILTERS, useCodeSearch, type CodeSearchFilters } from './code-search';
import { findAll, Highlighted } from './highlight';
import { useRecentSearches } from './recent-searches';

type Scope = 'code' | 'repositories' | 'projects' | 'members';
const SCOPES: { value: Scope; label: string }[] = [
  { value: 'code', label: 'Code' },
  { value: 'repositories', label: 'Repositories' },
  { value: 'projects', label: 'Projects' },
  { value: 'members', label: 'Members' },
];

function useDebounced<T>(value: T, delay = 400): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

export function SearchScreen() {
  const { workspace, query } = useCurrentWorkspace();
  const [text, setText] = useState('');
  const [scope, setScope] = useState<Scope>('code');
  const [filters, setFilters] = useState<CodeSearchFilters>(NO_FILTERS);
  // Held here because the header moves between the empty screen and the results list.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const bar = useRef<SearchBarCommands>(null);
  const term = useDebounced(text.trim());
  const applied = useDebounced(filters);
  const { recent, remember, clear } = useRecentSearches();

  const header = (
    <View style={styles.header}>
      <ChipPicker label="Search in" options={SCOPES} value={scope} onChange={setScope} />
      {scope === 'code' ? <Filters value={filters} onChange={setFilters} open={filtersOpen} onToggle={() => setFiltersOpen(!filtersOpen)} /> : null}
    </View>
  );
  const props = { term, header, onOpen: () => remember(term) };

  return (
    <>
      <Stack.SearchBar
        ref={bar}
        placeholder="Search this workspace"
        autoCapitalize="none"
        hideWhenScrolling={false}
        onChangeText={(e) => setText(e.nativeEvent.text)}
        onSearchButtonPress={(e) => remember(e.nativeEvent.text)}
        onCancelButtonPress={() => setText('')}
      />
      <WorkspaceMenu />
      {!workspace ? (
        <Screen onRefresh={query.refetch}>
          {query.isPending ? <Loading /> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : <EmptyState title="No workspaces" />}
        </Screen>
      ) : term.length < 2 || !text.trim() ? (
        <Screen>
          {header}
          {recent.length ? (
            <Section
              title="Recent searches"
              action={
                <Button
                  kind="plain"
                  title="Clear"
                  accessibilityHint="Removes all recent searches"
                  onPress={() => {
                    void confirm({ title: 'Clear recent searches?', action: 'Clear', destructive: true }).then((ok) => ok && clear());
                  }}
                />
              }>
              {recent.map((value) => (
                <Row
                  key={value}
                  leading="history"
                  title={value}
                  accessibilityLabel={`Search for ${value}`}
                  onPress={() => {
                    setText(value);
                    bar.current?.setText(value);
                  }}
                />
              ))}
            </Section>
          ) : (
            <EmptyState icon="search" title="Search the workspace" message={`Find code, repositories, projects and people in ${workspace}.`} />
          )}
        </Screen>
      ) : scope === 'code' ? (
        <CodeSearch workspace={workspace} filters={applied} {...props} />
      ) : scope === 'repositories' ? (
        <RepositorySearch workspace={workspace} {...props} />
      ) : scope === 'projects' ? (
        <ProjectSearch workspace={workspace} {...props} />
      ) : (
        <MemberSearch workspace={workspace} {...props} />
      )}
    </>
  );
}

interface FiltersProps {
  value: CodeSearchFilters;
  onChange: (value: CodeSearchFilters) => void;
  open: boolean;
  onToggle: () => void;
}

function Filters({ value, onChange, open, onToggle }: FiltersProps) {
  const used = Object.values(value).filter((v) => v.trim()).length;
  const field = (key: keyof CodeSearchFilters, label: string, placeholder: string) => (
    <TextField
      label={label}
      placeholder={placeholder}
      autoCapitalize="none"
      autoCorrect={false}
      value={value[key]}
      onChangeText={(v) => onChange({ ...value, [key]: v })}
    />
  );
  return (
    <View style={styles.filters}>
      <Button
        kind="plain"
        icon="filter"
        title={open ? 'Hide filters' : used ? `Filters (${used})` : 'Filters'}
        onPress={onToggle}
      />
      {open ? (
        <>
          {field('repository', 'Repository', 'Slug, such as web-*')}
          {field('path', 'Path', 'Folder, file or pattern like */main.go')}
          {field('language', 'Language', 'Such as go or typescript')}
          {used ? <Button kind="plain" title="Clear filters" onPress={() => onChange(NO_FILTERS)} /> : null}
        </>
      ) : null}
    </View>
  );
}

interface ResultsProps {
  workspace: string;
  term: string;
  header: React.ReactElement;
  onOpen: () => void;
}

/** A plain element, not a component: remounting the header would drop keyboard focus in the filters. */
const listHeader = (header: React.ReactElement, summary?: string) => (
  <View style={styles.listHeader}>
    {header}
    {summary ? (
      <Text variant="caption" color="textMuted" accessibilityLiveRegion="polite">
        {summary}
      </Text>
    ) : null}
  </View>
);

function CodeSearch({ workspace, term, filters, header, onOpen }: ResultsProps & { filters: CodeSearchFilters }) {
  const result = useCodeSearch(workspace, term, filters);
  const colors = useColors();
  const unavailable = result.emptyCause?.reason === 'REQUESTED_WORKSPACES_NOT_ACCESSIBLE';
  return (
    <PagedList
      result={result}
      style={{ backgroundColor: colors.background }}
      keyboardDismissMode="on-drag"
      ListHeaderComponent={listHeader(header, result.total ? `About ${plural(result.total, 'result')}` : undefined)}
      keyExtractor={(f) => `${f.repositoryId}/${f.path}@${f.version}`}
      renderItem={(file) => <CodeResult workspace={workspace} file={file} term={term} onOpen={onOpen} />}
      empty={
        unavailable
          ? {
              icon: 'search',
              title: 'Code search isn’t available yet',
              message: `Bitbucket isn't searching ${workspace} for you. It may need to be switched on by searching once on bitbucket.org, and new indexes take a while.`,
            }
          : { icon: 'search', title: 'No matching code', message: result.emptyCause?.message ?? 'Only default branches are searched.' }
      }
    />
  );
}

/** A name with the search term marked. */
function Marked({ text, term }: { text: string; term: string }) {
  return (
    <Text variant="label">
      <Highlighted text={text} ranges={findAll(text, term)} />
    </Text>
  );
}

function RepositorySearch({ workspace, term, header, onOpen }: ResultsProps) {
  const result = usePagedQuery<Repository>(['repositories', workspace, 'search'], path`/repositories/${workspace}`, {
    q: `name ~ ${quote(term)} OR description ~ ${quote(term)}`,
    sort: '-updated_on',
    pagelen: 30,
  });
  return (
    <PagedList
      result={result}
      keyboardDismissMode="on-drag"
      ListHeaderComponent={listHeader(header)}
      keyExtractor={(r) => r.uuid}
      renderItem={(repo) => (
        <Row
          leading={repo.is_private ? 'lock' : 'repository'}
          title={<Marked text={repo.name} term={term} />}
          subtitle={repo.description}
          href={links.repo(repoCoords(repo))}
          onPress={onOpen}
        />
      )}
      empty={{ icon: 'repository', title: 'No matching repositories' }}
    />
  );
}

function ProjectSearch({ workspace, term, header, onOpen }: ResultsProps) {
  const result = usePagedQuery<Project>(['projects', workspace, 'search'], path`/workspaces/${workspace}/projects`, {
    q: `name ~ ${quote(term)} OR key ~ ${quote(term)}`,
    sort: 'name',
  });
  return (
    <PagedList
      result={result}
      keyboardDismissMode="on-drag"
      ListHeaderComponent={listHeader(header)}
      keyExtractor={(p) => p.uuid}
      renderItem={(project) => (
        <Row
          leading="project"
          title={<Marked text={project.name} term={term} />}
          subtitle={project.key}
          href={links.project(workspace, project.key)}
          onPress={onOpen}
        />
      )}
      empty={{ icon: 'project', title: 'No matching projects' }}
    />
  );
}

/** Bitbucket can't filter members by name, so this filters the pages as they load. */
function MemberSearch({ workspace, term, header, onOpen }: ResultsProps) {
  const members = useMembers(workspace);
  const needle = term.toLowerCase();
  const items = members.items.filter((m) => `${m.user.display_name} ${m.user.nickname ?? ''}`.toLowerCase().includes(needle));
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = members;
  useEffect(() => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage]);
  return (
    <PagedList
      result={{ ...members, items }}
      keyboardDismissMode="on-drag"
      ListHeaderComponent={listHeader(header)}
      keyExtractor={(m) => m.user.uuid}
      renderItem={({ user }) => (
        <Row
          leading={<Avatar account={user} />}
          title={<Marked text={user.display_name} term={term} />}
          subtitle={user.nickname}
          href={links.user(workspace, user.uuid)}
          onPress={onOpen}
        />
      )}
      empty={{ icon: 'people', title: 'No matching members' }}
    />
  );
}

const styles = StyleSheet.create({
  header: { gap: space.md },
  listHeader: { padding: space.lg, gap: space.sm },
  filters: { gap: space.sm },
});
