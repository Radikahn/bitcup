/** Self-hosted runners, for a repository or a whole workspace. */
import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { usePagedQuery } from '@/api/hooks';
import type { RepoRef } from '@/lib/links';
import { Button, confirm, hapticSuccess, PagedList, Pill, Row, showError, space, Text, TextField, type Tone } from '@/ui';
import { useChange } from '../actions';
import { repoKey, repoPath, usePatchList } from '../api';
import { explainList } from '../errors';
import type { Runner } from '../types';
import { FormSheet } from './form-sheet';

export interface RunnerScope {
  /** No scope's key may start with another's: a change is written to every list under its key. */
  key: readonly unknown[];
  url: string;
  place: 'repository' | 'workspace';
}
export const repositoryRunners = (repo: RepoRef): RunnerScope => ({
  key: repoKey('runners', repo),
  url: `${repoPath(repo)}/pipelines-config/runners`,
  place: 'repository',
});
export const workspaceRunners = (workspace: string): RunnerScope => ({
  key: ['workspace-runners', workspace],
  url: path`/workspaces/${workspace}/pipelines-config/runners`,
  place: 'workspace',
});

const states: Record<string, [label: string, tone: Tone]> = {
  ONLINE: ['Online', 'success'],
  ENABLED: ['Enabled', 'success'],
  OFFLINE: ['Offline', 'neutral'],
  UNHEALTHY: ['Unhealthy', 'danger'],
  DISABLED: ['Disabled', 'warning'],
  UNREGISTERED: ['Not registered', 'neutral'],
};
const stateOf = (runner: Runner) => states[runner.state?.status ?? ''] ?? ['Unknown', 'neutral' as Tone];

export function RunnerList({ scope }: { scope: RunnerScope }) {
  const runners = usePagedQuery<Runner>(scope.key, scope.url, { pagelen: 100 });
  const [adding, setAdding] = useState(false);
  const [selected, setSelected] = useState<Runner | null>(null);
  return (
    <>
      <PagedList
        result={explainList(runners, scope.place)}
        keyExtractor={(r) => r.uuid}
        empty={{ title: 'No runners', message: 'A runner builds on your own machine, without using build minutes.', icon: 'pipeline' }}
        ListHeaderComponent={
          <View style={styles.header}>
            <Button title="Add runner" icon="add" onPress={() => setAdding(true)} />
          </View>
        }
        renderItem={(r) => {
          const [label, tone] = stateOf(r);
          return (
            <Row
              title={r.name}
              subtitle={r.labels.join(', ')}
              trailing={<Pill label={label} tone={tone} />}
              onPress={() => setSelected(r)}
              accessibilityLabel={`${r.name}, ${label}, labels ${r.labels.join(', ')}`}
            />
          );
        }}
      />
      {adding ? <NewRunner scope={scope} onClose={() => setAdding(false)} /> : null}
      {selected ? <RunnerSheet scope={scope} runner={selected} onClose={() => setSelected(null)} /> : null}
    </>
  );
}

function RunnerSheet({ scope, runner, onClose }: { scope: RunnerScope; runner: Runner; onClose: () => void }) {
  const patch = usePatchList<Runner>(scope.key);
  const url = `${scope.url}${path`/${runner.uuid}`}`;
  const disabled = runner.state?.status === 'DISABLED';
  const [label] = stateOf(runner);

  const toggle = useChange(
    "Couldn't change the runner",
    // The API answers with the runner as it was, so the change is applied here from what was sent.
    async (client, status: string) => {
      // The name and labels have to be sent too, so take them as they are now, not as the list had them.
      const latest = await client.get<Runner>(url);
      await client.put(url, { name: latest.name, labels: latest.labels, state: { status } });
      return latest;
    },
    (latest, status) => {
      patch.replace({ ...latest, state: { ...latest.state, status } });
      onClose();
    },
  );
  const remove = useChange(
    "Couldn't delete the runner",
    (client) => client.delete(url),
    () => {
      patch.remove(runner.uuid);
      onClose();
    },
  );
  const onDelete = async () => {
    const ok = await confirm({
      title: `Delete ${runner.name}?`,
      message: "Steps that ask for its labels wait until another runner can take them. This can't be undone.",
      action: 'Delete',
      destructive: true,
    });
    if (ok) remove.mutate(undefined);
  };

  return (
    <FormSheet title={runner.name} onClose={onClose}>
      <Text>{`${label}. Labels: ${runner.labels.join(', ')}`}</Text>
      {runner.state?.status === 'UNREGISTERED' ? (
        <Text color="textMuted">Start it with the credentials shown when it was created to register it.</Text>
      ) : (
        <Button
          kind="secondary"
          title={disabled ? 'Enable runner' : 'Disable runner'}
          loading={toggle.isPending}
          onPress={() => toggle.mutate(disabled ? 'ENABLED' : 'DISABLED')}
        />
      )}
      <Button kind="danger" title="Delete runner" icon="delete" loading={remove.isPending} onPress={() => void onDelete()} />
    </FormSheet>
  );
}

function NewRunner({ scope, onClose }: { scope: RunnerScope; onClose: () => void }) {
  const patch = usePatchList<Runner>(scope.key);
  const [name, setName] = useState('');
  const [labels, setLabels] = useState('self.hosted, linux');
  const [created, setCreated] = useState<Runner | null>(null);

  const create = useChange(
    "Couldn't add the runner",
    (client) =>
      client.post<Runner>(scope.url, {
        name: name.trim(),
        labels: labels.split(',').map((l) => l.trim()).filter(Boolean),
      }),
    (runner) => {
      // The secret is only shown here; it has no business in the cache.
      patch.add({ ...runner, oauth_client: { id: runner.oauth_client?.id } });
      setCreated(runner);
    },
  );
  const copy = async (value: string) => {
    try {
      await Clipboard.setStringAsync(value);
      hapticSuccess();
    } catch (error) {
      showError("Couldn't copy", error);
    }
  };

  if (created) {
    return (
      <FormSheet title="Runner added" onClose={onClose}>
        <Text>
          Copy these now. The secret is shown only once, and the runner needs both, with the command from its setup page, to register.
        </Text>
        {(
          [
            ['Client ID', created.oauth_client?.id],
            ['Client secret', created.oauth_client?.secret],
            ['Runner UUID', created.uuid],
          ] as const
        ).map(([title, value]) =>
          value ? (
            <View key={title} style={styles.secret}>
              <Text variant="caption" color="textMuted">
                {title}
              </Text>
              <Text variant="mono" selectable>
                {value}
              </Text>
              <Button kind="secondary" icon="copy" title={`Copy ${title.toLowerCase()}`} onPress={() => void copy(value)} />
            </View>
          ) : null,
        )}
        <Button title="Done" onPress={onClose} />
      </FormSheet>
    );
  }

  return (
    <FormSheet title="New runner" onClose={onClose}>
      <TextField label="Name" value={name} onChangeText={setName} autoCorrect={false} />
      <TextField
        label="Labels"
        value={labels}
        onChangeText={setLabels}
        autoCapitalize="none"
        autoCorrect={false}
        hint="Separate with commas. Steps choose a runner with runs-on."
      />
      <Button title="Add runner" disabled={!name.trim()} loading={create.isPending} onPress={() => create.mutate(undefined)} />
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  header: { padding: space.lg },
  secret: { gap: space.xs },
});
