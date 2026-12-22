import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { useApiQuery, usePagedQuery } from '@/api/hooks';
import { RefSheet } from '@/features/repositories/components/ref-picker';
import { useRepository } from '@/features/repositories/hooks';
import { fullDate } from '@/lib/format';
import { links, type RepoRef } from '@/lib/links';
import {
  Button,
  ChipPicker,
  confirm,
  EmptyState,
  Icon,
  InlineError,
  Loading,
  PagedList,
  Pill,
  QueryScreen,
  Row,
  Screen,
  Section,
  space,
  SwitchField,
  Text,
  TextField,
} from '@/ui';
import { useChange } from '../actions';
import { repoKey, repoPath, usePatchList, useRepoRef } from '../api';
import { routes } from '../routes';
import { parseDefinitions } from '../run/definitions';
import type { Pipeline, Schedule } from '../types';
import { buildCron, describeCron, type Frequency } from './cron';

const listKey = (repo: RepoRef) => repoKey('schedules', repo);
const listUrl = (repo: RepoRef) => `${repoPath(repo)}/pipelines_config/schedules`;
const what = ({ target }: Schedule) =>
  [target.ref_name, target.selector?.type === 'custom' ? target.selector.pattern : null].filter(Boolean).join(' · ');

function useSchedules(repo: RepoRef) {
  return usePagedQuery<Schedule>(listKey(repo), listUrl(repo), { pagelen: 100 });
}

export function SchedulesScreen() {
  const repo = useRepoRef();
  const schedules = useSchedules(repo);
  return (
    <>
      <Stack.Screen options={{ title: 'Schedules' }} />
      <PagedList
        result={schedules}
        keyExtractor={(s) => s.uuid}
        empty={{ title: 'No schedules', message: 'A schedule runs a pipeline at set times.', icon: 'schedule' }}
        ListHeaderComponent={
          <View style={styles.header}>
            <Button title="New schedule" icon="add" onPress={() => router.push(routes.schedule(repo))} />
          </View>
        }
        renderItem={(s) => (
          <Row
            leading="schedule"
            title={describeCron(s.cron_pattern)}
            subtitle={what(s)}
            trailing={s.enabled ? undefined : <Pill label="Off" />}
            href={routes.schedule(repo, s.uuid)}
            accessibilityLabel={`${describeCron(s.cron_pattern)}, ${what(s)}, ${s.enabled ? 'on' : 'off'}`}
          />
        )}
      />
    </>
  );
}

export function ScheduleScreen() {
  const repo = useRepoRef();
  const { uuid } = useLocalSearchParams<{ uuid?: string }>();
  return uuid ? <ExistingSchedule repo={repo} uuid={uuid} /> : <NewSchedule repo={repo} />;
}

function ExistingSchedule({ repo, uuid }: { repo: RepoRef; uuid: string }) {
  const url = `${listUrl(repo)}${path`/${uuid}`}`;
  const patch = usePatchList<Schedule>(listKey(repo));
  const queryClient = useQueryClient();
  const key = [...repoKey('schedule', repo), uuid];
  const schedule = useApiQuery(key, (client, signal) => client.get<Schedule>(url, { signal }));
  const executions = useApiQuery([...key, 'executions'], (client, signal) =>
    client.get<{ values: { pipeline?: Pipeline; created_on?: string; error?: { message?: string } }[] }>(`${url}/executions`, {
      query: { pagelen: 10 },
      signal,
    }),
  );
  const [enabled, setEnabled] = useState<boolean>();

  const toggle = useChange(
    "Couldn't change the schedule",
    (client, next: boolean) => client.put<Schedule>(url, { enabled: next }),
    (saved) => {
      patch.replace(saved);
      queryClient.setQueryData(key, saved);
    },
    () => setEnabled(undefined),
  );
  const remove = useChange(
    "Couldn't delete the schedule",
    (client) => client.delete(url),
    () => {
      patch.remove(uuid);
      router.back();
    },
  );
  const onDelete = async () => {
    if (await confirm({ title: 'Delete this schedule?', message: 'It stops running from now on.', action: 'Delete', destructive: true })) {
      remove.mutate(undefined);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Schedule' }} />
      <QueryScreen query={schedule}>
        {(s) => (
          <>
            <View style={styles.group}>
              <Text variant="title" accessibilityRole="header">
                {describeCron(s.cron_pattern)}
              </Text>
              <Text color="textMuted">{what(s)}</Text>
              <Text variant="mono" color="textMuted">
                {s.cron_pattern}
              </Text>
            </View>
            <SwitchField
              label="On"
              hint="Only this can be changed. To change the time or branch, make a new schedule."
              value={enabled ?? s.enabled}
              disabled={toggle.isPending}
              onValueChange={(next) => {
                setEnabled(next);
                toggle.mutate(next);
              }}
            />
            {executions.data?.values.length ? (
              <Section title="Recent runs">
                {executions.data.values.map((run, i) => (
                  <Row
                    key={run.pipeline?.uuid ?? i}
                    title={run.pipeline ? `#${run.pipeline.build_number}` : (run.error?.message ?? 'Did not start')}
                    subtitle={run.created_on ? fullDate(run.created_on) : undefined}
                    href={run.pipeline ? links.pipeline(repo, run.pipeline.uuid) : undefined}
                  />
                ))}
              </Section>
            ) : null}
            <Button kind="danger" title="Delete schedule" icon="delete" loading={remove.isPending} onPress={() => void onDelete()} />
          </>
        )}
      </QueryScreen>
    </>
  );
}

const DEFAULT = 'default';

function NewSchedule({ repo }: { repo: RepoRef }) {
  const patch = usePatchList<Schedule>(listKey(repo));
  const repository = useRepository(repo);
  const [picked, setPicked] = useState<{ name: string; hash: string }>();
  const [picking, setPicking] = useState(false);
  const [pipeline, setPipeline] = useState(DEFAULT);
  const [frequency, setFrequency] = useState<Frequency | 'custom'>('daily');
  const [hour, setHour] = useState('6');
  const [minute, setMinute] = useState('0');
  const [weekday, setWeekday] = useState('2');
  const [day, setDay] = useState('1');
  const [custom, setCustom] = useState('0 0 6 * * ? *');

  const branch = picked?.name ?? repository.data?.mainbranch?.name;
  // The custom pipelines on offer are the ones the chosen branch defines.
  const customs = useApiQuery(
    [...repoKey('pipeline-definitions', repo), 'custom', branch],
    async (client, signal) => {
      const hash = picked?.hash ?? (await client.get<{ target: { hash: string } }>(`${repoPath(repo)}${path`/refs/branches/${branch!}`}`, { signal })).target.hash;
      const source = await client.getText(`${repoPath(repo)}${path`/src/${hash}/bitbucket-pipelines.yml`}`, { signal });
      return parseDefinitions(source)
        .filter((d) => d.type === 'custom')
        .map((d) => d.pattern);
    },
    { enabled: !!branch },
  );

  const within = (text: string, min: number, max: number) => /^\d+$/.test(text) && Number(text) >= min && Number(text) <= max;
  const problems = {
    hour: frequency !== 'hourly' && !within(hour, 0, 23) ? '0 to 23' : undefined,
    minute: !within(minute, 0, 59) ? '0 to 59' : undefined,
    day: frequency === 'monthly' && !within(day, 1, 31) ? '1 to 31' : undefined,
  };
  const cron =
    frequency === 'custom'
      ? custom.trim()
      : buildCron({ frequency, hour: Number(hour), minute: Number(minute), weekday: Number(weekday), day: Number(day) });
  const valid = frequency === 'custom' ? cron.split(/\s+/).length >= 6 : !Object.values(problems).some(Boolean);

  const create = useChange(
    "Couldn't create the schedule",
    (client) =>
      client.post<Schedule>(listUrl(repo), {
        type: 'pipeline_schedule',
        enabled: true,
        cron_pattern: cron,
        target: {
          type: 'pipeline_ref_target',
          ref_type: 'branch',
          ref_name: branch,
          selector: pipeline === DEFAULT ? { type: 'branches', pattern: branch } : { type: 'custom', pattern: pipeline },
        },
      }),
    (schedule) => {
      patch.add(schedule);
      router.back();
    },
  );

  if (!branch) {
    return (
      <Screen>
        <Stack.Screen options={{ title: 'New schedule' }} />
        {repository.error ? (
          <InlineError error={repository.error} onRetry={() => void repository.refetch()} />
        ) : repository.data ? (
          <EmptyState title="No branches yet" message="Push a commit before scheduling a pipeline." icon="branch" />
        ) : (
          <Loading />
        )}
      </Screen>
    );
  }

  return (
    <Screen>
      <Stack.Screen options={{ title: 'New schedule' }} />
      <Section title="Branch">
        <Row leading="branch" title={branch} trailing={<Icon name="chevron" size={13} />} onPress={() => setPicking(true)} accessibilityLabel={`Branch ${branch}. Change`} />
      </Section>
      <View style={styles.group}>
        <Text variant="heading" accessibilityRole="header">
          Pipeline
        </Text>
        <ChipPicker
          label="Pipeline"
          value={pipeline}
          onChange={setPipeline}
          options={[{ value: DEFAULT, label: 'Branch or default' }, ...(customs.data ?? []).map((name) => ({ value: name, label: name }))]}
        />
      </View>
      <View style={styles.group}>
        <Text variant="heading" accessibilityRole="header">
          When
        </Text>
        <ChipPicker
          label="How often"
          value={frequency}
          onChange={setFrequency}
          options={[
            { value: 'hourly', label: 'Hourly' },
            { value: 'daily', label: 'Daily' },
            { value: 'weekly', label: 'Weekly' },
            { value: 'monthly', label: 'Monthly' },
            { value: 'custom', label: 'Cron' },
          ]}
        />
        {frequency === 'weekly' ? (
          <ChipPicker
            label="Day of the week"
            value={weekday}
            onChange={setWeekday}
            options={['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((label, i) => ({ value: String(i + 1), label }))}
          />
        ) : null}
        {frequency === 'monthly' ? (
          <TextField label="Day of the month" value={day} onChangeText={setDay} keyboardType="number-pad" error={problems.day} />
        ) : null}
        {frequency === 'custom' ? (
          <TextField
            label="Cron expression"
            value={custom}
            onChangeText={setCustom}
            autoCorrect={false}
            hint="Quartz format: second minute hour day month weekday year."
          />
        ) : (
          <View style={styles.time}>
            {frequency !== 'hourly' ? (
              <View style={styles.flex}>
                <TextField label="Hour (UTC)" value={hour} onChangeText={setHour} keyboardType="number-pad" error={problems.hour} />
              </View>
            ) : null}
            <View style={styles.flex}>
              <TextField label="Minute" value={minute} onChangeText={setMinute} keyboardType="number-pad" error={problems.minute} />
            </View>
          </View>
        )}
        <Text color="textMuted" accessibilityLiveRegion="polite">
          {valid ? describeCron(cron) : 'Check the time above.'}
        </Text>
      </View>
      <Button title="Create schedule" disabled={!valid} loading={create.isPending} onPress={() => create.mutate(undefined)} />
      <RefSheet
        repo={repo}
        visible={picking}
        title="Choose a branch"
        value={branch}
        offer="branches"
        onPick={(ref) => {
          if (ref) setPicked(ref);
          setPipeline(DEFAULT);
        }}
        onClose={() => setPicking(false)}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { padding: space.lg },
  group: { gap: space.sm },
  time: { flexDirection: 'row', gap: space.md },
});
