/** One list and editor for repository, workspace and deployment environment variables. */
import { useMutation } from '@tanstack/react-query';
import { useState, type ReactElement } from 'react';
import { StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { usePagedQuery } from '@/api/hooks';
import { useClient } from '@/auth/session-provider';
import type { RepoRef } from '@/lib/links';
import { Button, confirm, hapticSuccess, PagedList, Row, showError, space, SwitchField, Text, TextField } from '@/ui';
import { repoKey, repoPath, usePatchList } from '../api';
import { explain, explainEnvironmentChange, explainList } from '../errors';
import type { Variable } from '../types';
import { FormSheet } from './form-sheet';

export interface VariableScope {
  /** No scope's key may start with another's: a change is written to every list under its key. */
  key: readonly unknown[];
  url: string;
  /** Turns a failed write into something a person can act on. */
  explain: (error: unknown) => unknown;
  place: 'repository' | 'workspace';
  note: string;
}

export const repositoryVariables = (repo: RepoRef): VariableScope => ({
  key: repoKey('variables', repo),
  url: `${repoPath(repo)}/pipelines_config/variables`,
  explain,
  place: 'repository',
  note: 'Every pipeline in this repository can read these.',
});

export const workspaceVariables = (workspace: string): VariableScope => ({
  key: ['workspace-variables', workspace],
  url: path`/workspaces/${workspace}/pipelines-config/variables`,
  explain,
  place: 'workspace',
  note: 'Every repository in this workspace can read these. A repository variable with the same name wins.',
});

export const environmentVariables = (repo: RepoRef, environment: string): VariableScope => ({
  key: [...repoKey('environment-variables', repo), environment],
  url: `${repoPath(repo)}${path`/deployments_config/environments/${environment}/variables`}`,
  explain: explainEnvironmentChange,
  place: 'repository',
  note: 'Only steps that deploy to this environment can read these.',
});

export function variableNameError(name: string): string | undefined {
  if (!name) return undefined;
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(name) ? undefined : 'Use letters, numbers and underscores, and don’t start with a number.';
}

function useVariableChanges(scope: VariableScope, onDone: () => void) {
  const client = useClient();
  const patch = usePatchList<Variable>(scope.key);
  const done = () => {
    hapticSuccess();
    onDone();
  };
  const save = useMutation({
    gcTime: 0, // Finished mutations keep what was sent, which can be a secret.
    mutationFn: async ({ uuid, ...body }: Omit<Variable, 'uuid'> & { uuid?: string }) => {
      const saved = uuid
        ? await client.put<Variable>(`${scope.url}${path`/${uuid}`}`, { uuid, ...body })
        : await client.post<Variable>(scope.url, body);
      // A secured value must not linger in the cache.
      return { uuid: saved.uuid, key: saved.key, secured: saved.secured, value: saved.secured ? undefined : saved.value };
    },
    onSuccess: (saved, { uuid }) => {
      if (uuid) patch.replace(saved);
      else patch.add(saved);
      done();
    },
    onError: (error) => showError("Couldn't save the variable", scope.explain(error)),
  });
  const remove = useMutation({
    mutationFn: (uuid: string) => client.delete(`${scope.url}${path`/${uuid}`}`),
    onSuccess: (_, uuid) => {
      patch.remove(uuid);
      done();
    },
    onError: (error) => showError("Couldn't delete the variable", scope.explain(error)),
  });
  return { save, remove };
}

export function VariableList({ scope, header }: { scope: VariableScope; header?: ReactElement }) {
  const variables = usePagedQuery<Variable>(scope.key, scope.url, { pagelen: 100 });
  const [editing, setEditing] = useState<Variable | 'new' | null>(null);
  return (
    <>
      <PagedList
        result={explainList(variables, scope.place)}
        keyExtractor={(v) => v.uuid}
        empty={{ title: 'No variables', message: 'Variables pass settings and secrets to your builds.', icon: 'key' }}
        ListHeaderComponent={
          <View style={styles.header}>
            {header}
            <Text variant="caption" color="textMuted">
              {scope.note}
            </Text>
            <Button title="Add variable" icon="add" onPress={() => setEditing('new')} />
          </View>
        }
        renderItem={(v) => (
          <Row
            leading={v.secured ? 'lock' : 'key'}
            title={v.key}
            subtitle={v.secured ? 'Secured' : v.value}
            onPress={() => setEditing(v)}
            accessibilityLabel={`Edit variable ${v.key}${v.secured ? ', secured' : ''}`}
          />
        )}
      />
      {editing ? (
        <VariableSheet scope={scope} variable={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      ) : null}
    </>
  );
}

function VariableSheet({ scope, variable, onClose }: { scope: VariableScope; variable: Variable | null; onClose: () => void }) {
  const [name, setName] = useState(variable?.key ?? '');
  const [value, setValue] = useState(variable?.value ?? '');
  const [secured, setSecured] = useState(variable?.secured ?? false);
  const { save, remove } = useVariableChanges(scope, onClose);

  const invalid = variableNameError(name);
  // The row is passed in: under the React Compiler, `variable!.key` in here is read while rendering.
  const onDelete = async (saved: Variable) => {
    const ok = await confirm({
      title: `Delete ${saved.key}?`,
      message: 'Builds that use it will no longer get a value.',
      action: 'Delete',
      destructive: true,
    });
    if (ok) remove.mutate(saved.uuid);
  };

  return (
    <FormSheet title={variable ? 'Edit variable' : 'New variable'} onClose={onClose}>
      <TextField label="Name" value={name} onChangeText={setName} autoCapitalize="characters" autoCorrect={false} error={invalid} />
      <TextField
        label="Value"
        value={value}
        onChangeText={setValue}
        secureTextEntry={secured}
        autoCapitalize="none"
        autoCorrect={false}
        hint={variable?.secured ? "The saved value can't be read back. Enter a new one to replace it." : undefined}
      />
      <SwitchField
        label="Secured"
        hint="Write-only: hidden in logs, and nobody can read it again, including you."
        value={secured}
        onValueChange={setSecured}
      />
      <View style={styles.actions}>
        <Button
          title="Save"
          loading={save.isPending}
          disabled={!name || !!invalid || !value}
          onPress={() => save.mutate({ uuid: variable?.uuid, key: name, value, secured })}
        />
        {variable ? <Button kind="danger" title="Delete variable" icon="delete" loading={remove.isPending} onPress={() => void onDelete(variable)} /> : null}
      </View>
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  header: { padding: space.lg, gap: space.md },
  actions: { gap: space.sm },
});
