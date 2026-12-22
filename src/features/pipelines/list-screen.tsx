import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { RefSheet } from '@/features/repositories/components/ref-picker';
import { links } from '@/lib/links';
import { useQueryParams } from '@/lib/query-params';
import { Button, ButtonRow, ChipPicker, PagedList, sfSymbol, space, Text } from '@/ui';
import { isActive, usePipelines, usePipelinesSetup, useRepoRef } from './api';
import { PipelineRow } from './pipeline-row';
import { listInterval, usePolling } from './polling';
import { SetupNotice } from './setup-notice';

const STATUSES = [
  { value: '', label: 'All' },
  { value: 'BUILDING', label: 'Running' },
  { value: 'PAUSED', label: 'Waiting' },
  { value: 'PASSED', label: 'Passed' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'STOPPED', label: 'Stopped' },
];

export function PipelineListScreen() {
  const repo = useRepoRef();
  const { branch: initialBranch } = useQueryParams<'branch'>();
  const [status, setStatus] = useState('');
  const [branch, setBranch] = useState(initialBranch);
  const [picking, setPicking] = useState(false);
  const [pulled, setPulled] = useState(false);
  const setup = usePipelinesSetup(repo);
  const pipelines = usePipelines(repo, { status: status || undefined, branch });

  const refresh = () => void pipelines.refetch({ cancelRefetch: false });
  usePolling(pipelines.items.some(isActive) && pipelines.error?.kind !== 'rate-limited', refresh, listInterval(pipelines));

  // Only a pull should show the spinner; background refreshes must not move the list.
  const shown = {
    ...pipelines,
    isRefetching: pulled && pipelines.isRefetching,
    refetch: ((options) => {
      setPulled(true);
      void setup.refetch();
      return pipelines.refetch(options).finally(() => setPulled(false));
    }) as typeof pipelines.refetch,
  };
  const filtered = !!(status || branch);

  return (
    <>
      <Stack.Screen options={{ title: 'Pipelines' }} />
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Menu icon="ellipsis" accessibilityLabel="More">
          <Stack.Toolbar.MenuAction icon={sfSymbol('deploy')} onPress={() => router.push(links.deployments(repo))}>
            Deployments
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon={sfSymbol('settings')} onPress={() => router.push(links.pipelineSettings(repo))}>
            Pipeline settings
          </Stack.Toolbar.MenuAction>
        </Stack.Toolbar.Menu>
      </Stack.Toolbar>
      <PagedList
        result={shown}
        keyExtractor={(p) => p.uuid}
        renderItem={(p) => <PipelineRow repo={repo} pipeline={p} />}
        empty={
          filtered
            ? { title: 'No matching runs', message: 'Try a different status or branch.', icon: 'filter' }
            : {
                title: 'No runs yet',
                message: 'A run starts when you push to a repository with a bitbucket-pipelines.yml file, or when you start one here.',
                icon: 'pipeline',
              }
        }
        ListHeaderComponent={
          <View style={styles.header}>
            <SetupNotice repo={repo} setup={setup.data} />
            <ButtonRow>
              <Button title="Run pipeline" icon="play" disabled={setup.data !== undefined && setup.data !== 'enabled'} onPress={() => router.push(links.runPipeline(repo, branch))} />
              <Button kind="secondary" title="Deployments" icon="deploy" onPress={() => router.push(links.deployments(repo))} />
            </ButtonRow>
            <ChipPicker label="Filter by status" options={STATUSES} value={status} onChange={setStatus} />
            <ButtonRow>
              <Button kind="secondary" icon="branch" title={branch ?? 'All branches'} accessibilityHint="Filters runs by branch" onPress={() => setPicking(true)} />
            </ButtonRow>
            {pipelines.total !== undefined && filtered ? (
              <Text variant="caption" color="textMuted">
                {pipelines.total === 1 ? '1 run matches' : `${pipelines.total} runs match`}
              </Text>
            ) : null}
          </View>
        }
      />
      <RefSheet
        repo={repo}
        visible={picking}
        title="Choose a branch"
        value={branch}
        offer="branches"
        anyLabel="All branches"
        onPick={(ref) => setBranch(ref?.name)}
        onClose={() => setPicking(false)}
      />
    </>
  );
}

const styles = StyleSheet.create({ header: { padding: space.lg, gap: space.md } });
