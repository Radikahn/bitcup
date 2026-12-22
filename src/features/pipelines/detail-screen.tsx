import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, useWindowDimensions, View } from 'react-native';

import { path } from '@/api/client';
import { useApiQuery } from '@/api/hooks';
import type { Commit } from '@/api/models';
import { duration, firstLine, fullDate, shortHash } from '@/lib/format';
import { links, type RepoRef } from '@/lib/links';
import { Button, ButtonRow, confirm, InlineError, Loading, Pill, QueryScreen, Row, Section, space, Text, useColors } from '@/ui';
import { sameTarget, useRunPipeline, useStartStep, useStopPipeline } from './actions';
import { isActive, repoKey, repoPath, usePipeline, usePipelineByNumber, useRepoRef, useSteps } from './api';
import { definitionLabel, elapsed, refKind, refLabel, triggerLabel } from './describe';
import { explain, isOutOfMinutes, OUT_OF_MINUTES_MESSAGE } from './errors';
import { usePolling } from './polling';
import { routes } from './routes';
import { describeStatus, isStoppable } from './status';
import { PipelineStatusPill, StatusMark } from './status-pill';
import type { Pipeline, Report, Step } from './types';

export function PipelineDetailScreen() {
  const repo = useRepoRef();
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const number = /^\d+$/.test(uuid) ? uuid : undefined;
  const found = usePipelineByNumber(repo, number);
  if (!number) return <PipelineDetail repo={repo} uuid={uuid} />;
  return (
    <>
      <Stack.Screen options={{ title: `Pipeline #${number}` }} />
      {found.data ? <PipelineDetail repo={repo} uuid={found.data} /> : <QueryScreen query={found}>{() => null}</QueryScreen>}
    </>
  );
}

function PipelineDetail({ repo, uuid }: { repo: RepoRef; uuid: string }) {
  const pipeline = usePipeline(repo, uuid);
  const steps = useSteps(repo, uuid);

  const waiting = [...(steps.data ?? []), ...(pipeline.data ? [pipeline.data] : [])].some(isActive);
  const refresh = () => Promise.all([pipeline.refetch({ cancelRefetch: false }), steps.refetch({ cancelRefetch: false })]);
  const limited = [pipeline.error, steps.error].some((error) => error?.kind === 'rate-limited');
  usePolling(waiting && !limited, refresh);

  return (
    <>
      <Stack.Screen options={{ title: pipeline.data ? `Pipeline #${pipeline.data.build_number}` : 'Pipeline' }} />
      <QueryScreen query={{ ...pipeline, refetch: refresh as unknown as typeof pipeline.refetch }}>
        {(data) => (
          <>
            {pipeline.error ? <InlineError error={pipeline.error} onRetry={() => void refresh()} /> : null}
            <Summary repo={repo} pipeline={data} />
            <Actions repo={repo} pipeline={data} />
            {steps.data ? (
              <Steps repo={repo} pipeline={data} steps={steps.data} />
            ) : steps.error ? (
              <InlineError error={explain(steps.error)} onRetry={() => void steps.refetch()} />
            ) : (
              <Loading />
            )}
            <Reports repo={repo} pipeline={data} />
          </>
        )}
      </QueryScreen>
    </>
  );
}

function Summary({ repo, pipeline }: { repo: RepoRef; pipeline: Pipeline }) {
  const colors = useColors();
  const { target, state } = pipeline;
  const hash = target.commit?.hash;
  const commit = useApiQuery(
    [...repoKey('pipeline-commit', repo), hash],
    (client, signal) => client.get<Commit>(`${repoPath(repo)}${path`/commit/${hash!}`}`, { signal }),
    { enabled: !!hash, staleTime: Infinity },
  );
  const problem = state.result?.error?.message;
  const definition = definitionLabel(target);
  const time = elapsed(pipeline);

  return (
    <>
      <View style={styles.summary}>
        <PipelineStatusPill state={state} />
        <Text variant="title" accessibilityRole="header">
          {commit.data ? firstLine(commit.data.message) : refLabel(target)}
        </Text>
      </View>
      {problem ? (
        <View style={[styles.problem, { backgroundColor: colors.dangerSoft }]}>
          <Text variant="caption" color="danger">
            {isOutOfMinutes(problem) ? OUT_OF_MINUTES_MESSAGE : problem}
          </Text>
        </View>
      ) : null}
      <Section>
        <Fact label={refKind(target)} value={refLabel(target)} />
        {hash ? (
          <Row title="Commit" trailing={shortHash(hash)} href={links.commit(repo, hash)} accessibilityLabel={`Commit ${shortHash(hash)}`} />
        ) : null}
        {definition ? <Fact label="Definition" value={definition} /> : null}
        <Fact label="Trigger" value={[triggerLabel(pipeline), pipeline.creator?.display_name ?? 'Former user'].join(' · ')} />
        <Fact label="Started" value={fullDate(pipeline.created_on)} />
        {pipeline.completed_on ? <Fact label="Finished" value={fullDate(pipeline.completed_on)} /> : null}
        {time ? <Fact label="Duration" value={time} /> : null}
        {pipeline.build_seconds_used !== undefined ? <Fact label="Build time used" value={duration(pipeline.build_seconds_used)} /> : null}
      </Section>
    </>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  // Beside its label, a date or branch name gets a few letters per line at the accessibility text sizes.
  const stacked = useWindowDimensions().fontScale > 1.5;
  return (
    <View style={[styles.fact, stacked && styles.factStacked]} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text variant="caption" color="textMuted">
        {label}
      </Text>
      <Text variant="label" style={!stacked && styles.factValue}>
        {value}
      </Text>
    </View>
  );
}

function Actions({ repo, pipeline }: { repo: RepoRef; pipeline: Pipeline }) {
  const stop = useStopPipeline(repo, pipeline.uuid);
  const run = useRunPipeline(repo);

  const onStop = async () => {
    const ok = await confirm({
      title: `Stop pipeline #${pipeline.build_number}?`,
      message: "Running steps are cancelled. A stopped pipeline can't be resumed.",
      action: 'Stop pipeline',
      destructive: true,
    });
    if (ok) stop.mutate();
  };

  const onRunAgain = async () => {
    const { target } = pipeline;
    const forPullRequest = target.type === 'pipeline_pullrequest_target';
    // Secured values never come back from the API, so a run with variables has to be filled in again.
    // The form can't do that for a pull request, which runs without them instead.
    if (pipeline.has_variables && !forPullRequest) {
      router.push(
        routes.run(repo, {
          ref: target.ref_name,
          refType: target.ref_type,
          commit: target.commit?.hash,
          definition: target.selector?.type === 'custom' ? target.selector.pattern : undefined,
        }),
      );
      return;
    }
    const commit = target.commit ? ` at ${shortHash(target.commit.hash)}` : '';
    const definition = definitionLabel(target);
    const what = `Starts a new pipeline for ${refLabel(target)}${commit}.${definition ? ` ${definition}.` : ''}${pipeline.has_variables ? " The variables it was given aren't used again." : ''}`;
    const ok = await confirm({ title: 'Run again?', message: what, action: 'Run again' });
    if (ok) run.mutate({ target: sameTarget(pipeline) }, { onSuccess: (next) => router.push(links.pipeline(repo, next.uuid)) });
  };

  return (
    <ButtonRow>
      {isStoppable(pipeline.state) ? (
        <Button kind="danger" icon="stop" title="Stop pipeline" loading={stop.isPending} onPress={() => void onStop()} />
      ) : (
        <Button kind="secondary" icon="refresh" title="Run again" loading={run.isPending} onPress={() => void onRunAgain()} />
      )}
    </ButtonRow>
  );
}

function Steps({ repo, pipeline, steps }: { repo: RepoRef; pipeline: Pipeline; steps: Step[] }) {
  const start = useStartStep(repo, pipeline.uuid);
  const onStart = async (step: Step, name: string) => {
    const ok = await confirm({ title: `Start "${name}"?`, message: 'This step was set to wait until someone starts it.', action: 'Start step' });
    if (ok) start.mutate(step);
  };

  if (!steps.length) {
    return (
      <Text color="textMuted">
        {isActive(pipeline) ? 'Steps appear once Bitbucket has read the configuration.' : 'This pipeline has no steps.'}
      </Text>
    );
  }
  return (
    <Section title="Steps">
      {steps.map((step, i) => {
        const name = step.name || `Step ${i + 1}`;
        const status = describeStatus(step.state);
        const manual = step.trigger?.type === 'pipeline_step_trigger_manual';
        const startable = manual && status.key === 'paused';
        const time = elapsed(step);
        return (
          <View key={step.uuid}>
            <Row
              leading={<StatusMark state={step.state} />}
              title={name}
              subtitle={[status.label, manual && status.key !== 'passed' ? 'Manual' : null, time].filter(Boolean).join(' · ')}
              href={routes.step(repo, pipeline.uuid, step.uuid)}
              accessibilityLabel={[name, status.label, manual ? 'manual step' : null, time].filter(Boolean).join(', ')}
            />
            {startable ? (
              <View style={styles.start}>
                <Button icon="play" title={`Start ${name}`} loading={start.isPending} onPress={() => void onStart(step, name)} />
              </View>
            ) : null}
          </View>
        );
      })}
    </Section>
  );
}

/** Code Insights reports that tools attached to this commit. */
function Reports({ repo, pipeline }: { repo: RepoRef; pipeline: Pipeline }) {
  const hash = pipeline.target.commit?.hash;
  const reports = useApiQuery(
    [...repoKey('reports', repo), hash],
    (client, signal) => client.getAll<Report>(`${repoPath(repo)}${path`/commit/${hash!}/reports`}`, { query: { pagelen: 100 }, signal }),
    { enabled: !!hash },
  );
  if (reports.error) return <InlineError error={explain(reports.error)} onRetry={() => void reports.refetch()} />;
  if (!hash || !reports.data?.length) return null;
  return (
    <Section title="Reports" footer="Reports belong to the commit, so other runs of it show the same ones.">
      {reports.data.map((report) => (
        <Row
          key={report.uuid}
          title={report.title}
          subtitle={report.reporter}
          trailing={report.result ? <ReportResultPill result={report.result} /> : undefined}
          href={routes.report(repo, pipeline.uuid, report.external_id ?? report.uuid, hash)}
        />
      ))}
    </Section>
  );
}

export function ReportResultPill({ result }: { result: NonNullable<Report['result']> }) {
  const look = { PASSED: ['Passed', 'success'], FAILED: ['Failed', 'danger'], PENDING: ['Pending', 'neutral'] } as const;
  return <Pill label={look[result][0]} tone={look[result][1]} />;
}

const styles = StyleSheet.create({
  summary: { gap: space.sm },
  problem: { padding: space.md, borderRadius: 10 },
  fact: { flexDirection: 'row', alignItems: 'center', gap: space.lg, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 48, flexWrap: 'wrap' },
  factStacked: { flexDirection: 'column', alignItems: 'flex-start', gap: space.xs },
  factValue: { flex: 1, textAlign: 'right' },
  start: { paddingHorizontal: space.lg, paddingBottom: space.md },
});
