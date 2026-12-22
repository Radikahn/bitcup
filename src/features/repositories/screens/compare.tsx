import { router, Stack } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { useApiQuery, usePagedQuery } from '@/api/hooks';
import type { Commit, DiffStat } from '@/api/models';
import { plural } from '@/lib/format';
import { links, type RepoRef } from '@/lib/links';
import { Button, ErrorState, IconButton, InlineError, Loading, Screen, Section, space, Text } from '@/ui';
import { DiffView } from '@/ui/rich';
import { repoKey, repoPath } from '../api';
import { CommitRow } from '../components/commit-row';
import { DiffFiles, isLargeDiff } from '../components/diff-files';
import { RefPicker } from '../components/ref-picker';
import { useRepoRoute, useRepository, useResolvedRef } from '../hooks';

export function CompareScreen() {
  const { id, params } = useRepoRoute<'from' | 'to'>();
  const repository = useRepository(id);
  const main = repository.data?.mainbranch?.name;
  const base = params.from || main;
  const head = params.to && params.to !== base ? params.to : undefined;
  const from = useResolvedRef(id, base);
  const to = useResolvedRef(id, head);
  const fromHash = from.data?.hash;
  const toHash = head ? to.data?.hash : undefined;
  const error = from.error ?? (head ? to.error : null);

  // Side by side, a branch name gets two letters per line at the accessibility text sizes.
  const stacked = useWindowDimensions().fontScale > 1.5;
  const pickers = (
    <View style={stacked ? styles.stack : styles.pickers}>
      <View style={[styles.picker, !stacked && styles.side]}>
        <Text variant="caption" color="textMuted">
          Base
        </Text>
        <RefPicker repo={id} label="Base" value={base} onSelect={(ref) => router.setParams({ from: ref })} />
      </View>
      <IconButton
        icon="swap"
        label="Swap base and compare"
        onPress={() => router.setParams({ from: head ?? base ?? '', to: head ? (base ?? '') : '' })}
      />
      <View style={[styles.picker, !stacked && styles.side]}>
        <Text variant="caption" color="textMuted">
          Compare
        </Text>
        <RefPicker repo={id} label="Compare" value={head} onSelect={(ref) => router.setParams({ to: ref })} />
      </View>
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ title: 'Compare' }} />
      {fromHash && toHash ? (
        <Comparison
          key={`${fromHash}..${toHash}`}
          id={id}
          from={fromHash}
          to={toHash}
          baseBranch={from.data?.kind === 'branch' ? base : undefined}
          headBranch={to.data?.kind === 'branch' ? head : undefined}
          pickers={pickers}
        />
      ) : (
        <Screen>
          {pickers}
          {error ? (
            <ErrorState
              error={error}
              onRetry={() => {
                void from.refetch();
                void to.refetch();
              }}
            />
          ) : head ? (
            <Loading />
          ) : (
            <Text color="textMuted">Choose a branch, tag or commit to compare with {base}.</Text>
          )}
        </Screen>
      )}
    </>
  );
}

interface ComparisonProps {
  id: RepoRef;
  from: string;
  to: string;
  /** Set when these sides are branches, which is what a pull request needs. */
  baseBranch?: string;
  headBranch?: string;
  pickers: ReactNode;
}

function Comparison({ id, from, to, baseBranch, headBranch, pickers }: ComparisonProps) {
  const [loadAnyway, setLoadAnyway] = useState(false);
  // Bitbucket's order is "source..destination", the reverse of git's.
  const spec = `${to}..${from}`;
  const commits = usePagedQuery<Commit>([...repoKey(id), 'compare', spec, 'commits'], `${repoPath(id)}/commits`, {
    include: to,
    exclude: from,
    pagelen: 20,
  });
  const diffstat = useApiQuery([...repoKey(id), 'compare', spec, 'diffstat'], (client, signal) =>
    client.getAll<DiffStat>(`${repoPath(id)}/diffstat/${spec}`, { query: { pagelen: 500 }, signal }, 2000),
  );
  const large = !!diffstat.data && isLargeDiff(diffstat.data);
  const diff = useApiQuery(
    [...repoKey(id), 'compare', spec, 'diff'],
    (client, signal) => client.getText(`${repoPath(id)}/diff/${spec}`, { signal }),
    { enabled: !!diffstat.data && (!large || loadAnyway) },
  );
  const nothing = diffstat.data?.length === 0 && !commits.isPending && !commits.items.length;

  const header = (
    <View style={styles.header}>
      {pickers}
      {nothing ? (
        <Text color="textMuted">There&apos;s nothing new to compare.</Text>
      ) : (
        <>
          {headBranch ? (
            <Button title="Create pull request" icon="pullRequest" onPress={() => router.push(links.newPullRequest(id, headBranch, baseBranch))} />
          ) : null}
          {commits.isError ? <InlineError error={commits.error} onRetry={() => void commits.refetch()} /> : null}
          {commits.items.length ? (
            <Section title={commits.hasNextPage ? `${commits.items.length}+ commits` : plural(commits.items.length, 'commit')}>
              {commits.items.map((c) => (
                <CommitRow key={c.hash} repo={id} commit={c} />
              ))}
            </Section>
          ) : null}
          {commits.hasNextPage ? (
            <Button kind="plain" title="Show more commits" loading={commits.isFetchingNextPage} onPress={() => void commits.fetchNextPage()} />
          ) : null}
          {diffstat.data?.length ? <DiffFiles repo={id} files={diffstat.data} /> : null}
          {diffstat.error ? <InlineError error={diffstat.error} onRetry={() => void diffstat.refetch()} /> : null}
          {large && !loadAnyway ? (
            <Button kind="secondary" title="Load large diff" onPress={() => setLoadAnyway(true)} />
          ) : diff.error ? (
            <InlineError error={diff.error} onRetry={() => void diff.refetch()} />
          ) : diff.data === undefined && !diffstat.error ? (
            <Loading label="Loading diff" />
          ) : null}
        </>
      )}
    </View>
  );

  return <DiffView diff={diff.data} header={header} />;
}

const styles = StyleSheet.create({
  header: { padding: space.lg, gap: space.lg },
  pickers: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  stack: { gap: space.sm, alignItems: 'flex-start' },
  picker: { gap: space.xs },
  side: { flex: 1 },
});
