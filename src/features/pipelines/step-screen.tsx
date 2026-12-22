import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useEffectEvent, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { ApiError } from '@/api/errors';
import { useApiQuery } from '@/api/hooks';
import { useClient } from '@/auth/session-provider';
import type { RepoRef } from '@/lib/links';
import { ChipPicker, EmptyState, ErrorState, Loading, Screen, useColors } from '@/ui';
import { repoKey, repoPath, useRepoRef, useSteps } from './api';
import { explain } from './errors';
import { fetchLog, noLog, type LogData } from './log/fetch-log';
import { logLines } from './log/log-buffer';
import { LogView } from './log/log-view';
import { usePolling } from './polling';
import { describeStatus } from './status';
import { TestResults } from './test-results';
import type { Step, TestSummary } from './types';

function useStepLog(repo: RepoRef, pipeline: string, step: Step | undefined, running: boolean) {
  const client = useClient();
  const queryClient = useQueryClient();
  const stepUuid = step?.uuid ?? '';
  const key = [...repoKey('pipeline', repo), pipeline, 'steps', stepUuid, 'log'];
  const url = `${repoPath(repo)}${path`/pipelines/${pipeline}/steps/${stepUuid}/log`}`;

  const log = useQuery<LogData, ApiError>({
    queryKey: key,
    queryFn: ({ signal }) => fetchLog(client, url, queryClient.getQueryData<LogData>(key) ?? noLog, step!, signal),
    enabled: !!step,
    // Comparing tens of thousands of lines on every chunk would cost more than re-rendering.
    structuralSharing: false,
  });

  const { refetch } = log;
  const refresh = () => refetch({ cancelRefetch: false });
  usePolling(running && log.error?.kind !== 'rate-limited', refresh, 3000);
  // The last lines arrive as the step finishes, after polling has stopped. A request already on its way may have missed them.
  const fetchRest = useEffectEvent(() => void (step && refetch({ cancelRefetch: true })));
  useEffect(() => {
    if (!running) fetchRest();
  }, [running, stepUuid]);
  return log;
}

export function StepScreen() {
  const repo = useRepoRef();
  const colors = useColors();
  const { uuid, step: stepUuid } = useLocalSearchParams<{ uuid: string; step: string }>();
  const steps = useSteps(repo, uuid);
  const step = steps.data?.find((s) => s.uuid === stepUuid);
  const status = describeStatus(step?.state);
  const running = !!step && status.active;
  usePolling((running || status.key === 'paused') && steps.error?.kind !== 'rate-limited', () => steps.refetch({ cancelRefetch: false }));

  const log = useStepLog(repo, uuid, step, running);
  const stepPath = `${repoPath(repo)}${path`/pipelines/${uuid}/steps/${stepUuid}`}`;
  const tests = useApiQuery(
    [...repoKey('pipeline', repo), uuid, 'steps', stepUuid, 'tests'],
    async (client, signal) => {
      try {
        return await client.get<TestSummary>(`${stepPath}/test_reports`, { signal });
      } catch (error) {
        // Most steps report no tests.
        if (error instanceof ApiError && error.kind === 'not-found') return null;
        throw error;
      }
    },
    { enabled: !!step && !running },
  );
  const [tab, setTab] = useState<'log' | 'tests'>('log');

  const total = tests.data?.number_of_test_cases ?? 0;
  const failed = (tests.data?.number_of_failed_test_cases ?? 0) + (tests.data?.number_of_error_test_cases ?? 0);
  const tabs = total ? (
    <ChipPicker
      label="Step output"
      value={tab}
      onChange={setTab}
      options={[
        { value: 'log', label: 'Log' },
        { value: 'tests', label: failed ? `Tests (${failed} failed)` : `Tests (${total})` },
      ]}
    />
  ) : null;

  const title = <Stack.Screen options={{ title: step?.name ?? 'Step' }} />;

  if (!step) {
    return (
      <Screen onRefresh={steps.refetch}>
        {title}
        {steps.error ? (
          <ErrorState error={explain(steps.error)} onRetry={() => void steps.refetch()} />
        ) : steps.data ? (
          <EmptyState title="Step not found" icon="pipeline" />
        ) : (
          <Loading />
        )}
      </Screen>
    );
  }

  if (tab === 'tests' && tests.data) {
    return (
      <Screen onRefresh={tests.refetch}>
        {title}
        {tabs}
        <TestResults stepPath={stepPath} queryKey={[...repoKey('pipeline', repo), uuid, 'steps', stepUuid]} summary={tests.data} />
      </Screen>
    );
  }

  const data = log.data;
  if (!data?.exists) {
    return (
      <Screen onRefresh={log.refetch}>
        {title}
        {tabs}
        {log.error ? (
          <ErrorState error={explain(log.error)} onRetry={() => void log.refetch()} />
        ) : !data ? (
          <Loading />
        ) : (
          <EmptyState {...noLogMessage(status.key)} icon="pipeline" />
        )}
      </Screen>
    );
  }

  return (
    <View style={[styles.flex, { backgroundColor: colors.background }]}>
      {/* The log's toolbar doesn't scroll, so it can't sit under a see-through header. */}
      <Stack.Screen options={{ title: step.name ?? 'Step', headerTransparent: false, headerLargeTitle: false }} />
      <LogView lines={logLines(data)} running={running} name={`${repo.repo}-${step.name ?? 'step'}`} header={tabs} />
    </View>
  );
}

function noLogMessage(status: ReturnType<typeof describeStatus>['key']) {
  if (status === 'paused') return { title: 'Waiting to be started', message: 'Start this step from the pipeline to see its log.' };
  if (status === 'pending' || status === 'running') return { title: 'No output yet', message: 'The log appears here as soon as the step writes it.' };
  if (status === 'not-run') return { title: "This step didn't run", message: 'There is no log for it.' };
  return { title: 'No log', message: 'Bitbucket has no log for this step. Old logs are deleted after a while.' };
}

const styles = StyleSheet.create({ flex: { flex: 1 } });
