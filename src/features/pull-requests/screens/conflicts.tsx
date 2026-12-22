import * as Clipboard from 'expo-clipboard';
import { Stack } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { links } from '@/lib/links';
import { Button, EmptyState, ErrorState, hapticSuccess, Loading, Row, Screen, Section, space, Text } from '@/ui';
import { explainConflict } from '../checks';
import { useConflicts, usePullRequest } from '../queries';
import { usePullRequestRoute } from '../route';

export function PullRequestConflicts() {
  const ref = usePullRequestRoute();
  const pullRequest = usePullRequest(ref);
  const pr = pullRequest.data;
  const conflicts = useConflicts(ref, pr);
  const error = pullRequest.error ?? conflicts.error;
  const refresh = async () => {
    await pullRequest.refetch();
    await conflicts.refetch();
  };
  // Single quotes: branch names may contain characters the shell would expand.
  const shell = (name: string) => `'${name.replace(/'/g, `'\\''`)}'`;
  const commands = pr ? ['git fetch origin', `git switch ${shell(pr.source.branch.name)}`, `git merge ${shell(`origin/${pr.destination.branch.name}`)}`].join('\n') : '';
  return (
    <>
      <Stack.Screen options={{ title: 'Conflicts' }} />
      <Screen onRefresh={refresh}>
        {error && !conflicts.data ? <ErrorState error={error} onRetry={() => void refresh()} /> : null}
        {!error && !conflicts.data ? <Loading label="Checking for conflicts" /> : null}
        {conflicts.data && !conflicts.data.length ? <EmptyState title="No conflicts" message="These branches can be merged cleanly." icon="approve" /> : null}
        {pr && conflicts.data?.length ? (
          <>
            <Section title={`Changed in both branches`}>
              {conflicts.data.map((c, i) => (
                <Row
                  key={`${c.path}${i}`}
                  leading="error"
                  title={c.path ?? 'Unknown file'}
                  titleLines={3}
                  subtitle={explainConflict(c.scenario, c.message)}
                  href={c.path ? links.pullRequestFiles(ref, ref.id, c.path) : undefined}
                />
              ))}
            </Section>
            <Section title="How to resolve" footer="Then fix each file, commit and push. This pull request updates by itself.">
              <View style={styles.commands}>
                <Text variant="mono" selectable>
                  {commands}
                </Text>
                <Button kind="secondary" icon="copy" title="Copy commands" onPress={() => void Clipboard.setStringAsync(commands).then(hapticSuccess)} />
              </View>
            </Section>
          </>
        ) : null}
      </Screen>
    </>
  );
}
const styles = StyleSheet.create({ commands: { padding: space.lg, gap: space.md } });
