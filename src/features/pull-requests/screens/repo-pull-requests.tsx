import { Stack, useRouter } from 'expo-router';
import { useDeferredValue, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useSession } from '@/auth/session-provider';
import { links } from '@/lib/links';
import { Button, ChipPicker, PagedList, sfSymbol, space } from '@/ui';
import { BranchPicker, PeoplePicker } from '../components/pickers';
import { PullRequestRow } from '../components/pull-request-row';
import { useRepoPullRequests, type RepoFilters } from '../queries';
import { useRepoRoute } from '../route';
import { STATES } from './my-pull-requests';

const SORTS = [
  { value: '-updated_on', label: 'Recently updated' },
  { value: '-created_on', label: 'Newest' },
  { value: 'created_on', label: 'Oldest' },
  { value: '-comment_count', label: 'Most discussed' },
];

export function RepoPullRequests() {
  const repo = useRepoRoute();
  const router = useRouter();
  const { user } = useSession();
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Omit<RepoFilters, 'text'>>({ state: 'OPEN', sort: '-updated_on', author: null, destination: null });
  const [picking, setPicking] = useState<'author' | 'destination' | null>(null);
  const change = (next: Partial<RepoFilters>) => setFilters((f) => ({ ...f, ...next }));

  useEffect(() => {
    const timer = setTimeout(() => setSearch(text), 300);
    return () => clearTimeout(timer);
  }, [text]);
  const { author, destination } = filters;
  const result = useRepoPullRequests(repo, { ...filters, text: useDeferredValue(search) });
  const filtered = !!(search || author || destination);
  const mine = author?.uuid === user.uuid;

  return (
    <>
      <Stack.Screen options={{ title: 'Pull requests' }} />
      <Stack.SearchBar placeholder="Title, branch or number" autoCapitalize="none" onChangeText={(e) => setText(e.nativeEvent.text)} onCancelButtonPress={() => setText('')} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon={sfSymbol('filter')} title="Filter and sort" accessibilityLabel="Filter and sort">
          <Stack.Toolbar.Menu inline title="Sort by">
            {SORTS.map(({ value, label }) => (
              <Stack.Toolbar.MenuAction key={value} isOn={filters.sort === value} onPress={() => change({ sort: value })}>
                {label}
              </Stack.Toolbar.MenuAction>
            ))}
          </Stack.Toolbar.Menu>
          <Stack.Toolbar.MenuAction isOn={mine} onPress={() => change({ author: mine ? null : user })}>
            Created by me
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction isOn={!!author && !mine} onPress={() => setPicking('author')}>
            Choose author
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction isOn={!!destination} onPress={() => setPicking('destination')}>
            Choose target branch
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
        <Stack.Toolbar.Button icon={sfSymbol('add')} accessibilityLabel="New pull request" onPress={() => router.push(links.newPullRequest(repo))} />
      </Stack.Toolbar>
      <PagedList
        result={result}
        keyExtractor={(pr) => String(pr.id)}
        empty={{
          title: filtered ? 'No matches' : `No ${filters.state.toLowerCase()} pull requests`,
          message: filtered ? 'Try different words or remove a filter.' : undefined,
          icon: 'pullRequest',
        }}
        ListHeaderComponent={
          <View style={styles.header}>
            <ChipPicker label="State" options={STATES} value={filters.state} onChange={(state) => change({ state })} />
            {author || destination ? (
              <View style={styles.filters}>
                {author ? <Button kind="secondary" icon="close" title={`By ${author.display_name}`} accessibilityHint="Removes this filter" onPress={() => change({ author: null })} /> : null}
                {destination ? <Button kind="secondary" icon="close" title={`Into ${destination}`} accessibilityHint="Removes this filter" onPress={() => change({ destination: null })} /> : null}
              </View>
            ) : null}
          </View>
        }
        renderItem={(pr) => <PullRequestRow pr={pr} />}
      />
      <PeoplePicker
        workspace={repo.workspace}
        visible={picking === 'author'}
        title="Author"
        selected={author ? [author] : []}
        onToggle={(account) => {
          change({ author: account });
          setPicking(null);
        }}
        onClose={() => setPicking(null)}
      />
      <BranchPicker repo={repo} visible={picking === 'destination'} title="Target branch" selected={destination} onSelect={(name) => change({ destination: name })} onClose={() => setPicking(null)} />
    </>
  );
}
const styles = StyleSheet.create({
  header: { gap: space.md, padding: space.lg },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
});
