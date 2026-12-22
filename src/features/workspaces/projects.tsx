import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { ApiError } from '@/api/errors';
import { useFreshQuery } from '@/api/hooks';
import type { Project } from '@/api/models';
import { useClient } from '@/auth/session-provider';
import { links } from '@/lib/links';
import { plural, timeAgo } from '@/lib/format';
import { Button, ButtonRow, confirm, hapticSuccess, PagedList, Pill, QueryScreen, Row, Screen, showError, space, SwitchField, Text, TextField } from '@/ui';
import { useCurrentWorkspace } from '@/workspace/current-workspace';
import { useProject, useProjectRepositories, useProjects } from './api';
import { RepositoryRow } from './rows';
import { routes } from './routes';

const projectPath = (workspace: string, key: string) => path`/workspaces/${workspace}/projects/${key}`;
const useIsAdmin = (workspace: string) => useCurrentWorkspace().workspaces.find((w) => w.workspace.slug === workspace)?.administrator ?? false;

export function ProjectList() {
  const { workspace } = useLocalSearchParams<{ workspace: string }>();
  const result = useProjects(workspace);
  const isAdmin = useIsAdmin(workspace);
  return (
    <>
      <Stack.Screen options={{ title: 'Projects' }} />
      <PagedList
        result={result}
        keyExtractor={(p) => p.uuid}
        ListHeaderComponent={
          isAdmin ? (
            <View style={styles.header}>
              <Button kind="secondary" icon="add" title="New project" onPress={() => router.push(routes.newProject(workspace))} />
            </View>
          ) : null
        }
        renderItem={(project) => (
          <Row
            leading={project.is_private === false ? 'project' : 'lock'}
            title={project.name}
            subtitle={project.description ?? ''}
            trailing={project.key}
            href={links.project(workspace, project.key)}
          />
        )}
        empty={{ icon: 'project', title: 'No projects', message: 'Projects group related repositories.' }}
      />
    </>
  );
}

export function ProjectDetail() {
  const { workspace, key } = useLocalSearchParams<{ workspace: string; key: string }>();
  const project = useProject(workspace, key);
  const repos = useProjectRepositories(workspace, key);
  const isAdmin = useIsAdmin(workspace);
  const client = useClient();
  const cache = useQueryClient();
  const [deleting, setDeleting] = useState(false);
  const data = project.data;
  const empty = !repos.isPending && !repos.isError && repos.items.length === 0;

  const remove = async () => {
    const ok = await confirm({ title: `Delete ${data?.name}?`, message: 'This can’t be undone.', action: 'Delete', destructive: true });
    if (!ok) return;
    setDeleting(true);
    try {
      await client.delete(projectPath(workspace, key));
      await cache.invalidateQueries({ queryKey: ['projects', workspace] });
      hapticSuccess();
      router.back();
    } catch (error) {
      showError("Couldn't delete the project", error);
      setDeleting(false);
    }
  };

  if (!data) {
    return (
      <>
        <Stack.Screen options={{ title: key }} />
        <QueryScreen query={project}>{() => null}</QueryScreen>
      </>
    );
  }
  return (
    <>
      <Stack.Screen options={{ title: data.name }} />
      <PagedList
        result={repos}
        keyExtractor={(r) => r.uuid}
        renderItem={(repo) => <RepositoryRow repo={repo} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.meta}>
              <Pill label={data.key} />
              <Pill label={data.is_private === false ? 'Public' : 'Private'} icon={data.is_private === false ? undefined : 'lock'} />
              {data.updated_on ? (
                <Text variant="caption" color="textMuted">
                  Updated {timeAgo(data.updated_on)}
                </Text>
              ) : null}
            </View>
            {data.description ? <Text selectable>{data.description}</Text> : null}
            {isAdmin ? (
              <>
                <ButtonRow>
                  <Button kind="secondary" icon="edit" title="Edit" onPress={() => router.push(routes.editProject(workspace, key))} />
                  <Button kind="secondary" icon="settings" title="Settings" onPress={() => router.push(links.projectSettings(workspace, key))} />
                  <Button kind="danger" icon="delete" title="Delete" disabled={!empty} loading={deleting} onPress={() => void remove()} />
                </ButtonRow>
                {!empty && repos.items.length ? (
                  <Text variant="caption" color="textMuted">
                    Only empty projects can be deleted. Move or delete its {plural(repos.total ?? repos.items.length, 'repository', 'repositories')} first.
                  </Text>
                ) : null}
              </>
            ) : null}
            <Text variant="heading" accessibilityRole="header">
              Repositories
            </Text>
          </View>
        }
        empty={{ icon: 'repository', title: 'No repositories in this project' }}
      />
    </>
  );
}

export function suggestKey(name: string): string {
  const words = name.replace(/[^A-Za-z0-9 _-]/g, '').split(/[ _-]+/).filter(Boolean);
  const key = words.length > 1 ? words.map((w) => w[0]).join('') : (words[0] ?? '').slice(0, 4);
  return key.replace(/^[0-9]+/, '').toUpperCase();
}

export function NewProject() {
  const { workspace } = useLocalSearchParams<{ workspace: string }>();
  return (
    <>
      <Stack.Screen options={{ title: 'New project' }} />
      <Screen>
        <ProjectForm workspace={workspace} />
      </Screen>
    </>
  );
}

export function EditProject() {
  const { workspace, key } = useLocalSearchParams<{ workspace: string; key: string }>();
  const project = useFreshQuery(['project', workspace, key], (client, signal) => client.get<Project>(projectPath(workspace, key), { signal }));
  return (
    <>
      <Stack.Screen options={{ title: 'Edit project' }} />
      <QueryScreen query={project}>{(data) => <ProjectForm key={JSON.stringify(data)} workspace={workspace} project={data} />}</QueryScreen>
    </>
  );
}

function ProjectForm({ workspace, project }: { workspace: string; project?: Project }) {
  const client = useClient();
  const cache = useQueryClient();
  const [name, setName] = useState(project?.name ?? '');
  const [typedKey, setKey] = useState(project?.key ?? '');
  const [keyTouched, setKeyTouched] = useState(!!project);
  const [description, setDescription] = useState(project?.description ?? '');
  const [isPrivate, setPrivate] = useState(project?.is_private ?? true);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const key = keyTouched ? typedKey : suggestKey(name);
  const keyValid = /^[A-Za-z][A-Za-z0-9_]*$/.test(key);

  const save = async () => {
    if (!isPrivate && project?.is_private !== false) {
      const ok = await confirm({ title: 'Make this project public?', message: 'Anyone on the internet will be able to see it.', action: 'Make public' });
      if (!ok) return;
    }
    if (project && key !== project.key) {
      const ok = await confirm({ title: 'Change the project key?', message: `Links that use ${project.key} will stop working.`, action: 'Change key', destructive: true });
      if (!ok) return;
    }
    setBusy(true);
    setErrors({});
    const body = { name: name.trim(), key, description: description.trim(), is_private: isPrivate };
    try {
      const saved = project
        ? await client.put<Project>(projectPath(workspace, project.key), body)
        : await client.post<Project>(path`/workspaces/${workspace}/projects`, body);
      await cache.invalidateQueries({ queryKey: ['projects', workspace] });
      cache.setQueryData(['project', workspace, saved.key], saved);
      hapticSuccess();
      if (project && saved.key === project.key) router.back();
      else if (project) router.dismissTo(links.project(workspace, saved.key));
      else router.replace(links.project(workspace, saved.key));
    } catch (error) {
      if (error instanceof ApiError && Object.keys(error.fields).length) setErrors(error.fields);
      else showError("Couldn't save the project", error);
      setBusy(false);
    }
  };

  return (
    <>
      <TextField label="Name" value={name} onChangeText={setName} error={errors.name?.[0]} autoFocus={!project} />
      <TextField
        label="Key"
        value={key}
        onChangeText={(v) => {
          setKeyTouched(true);
          setKey(v);
        }}
        autoCapitalize="characters"
        autoCorrect={false}
        error={errors.key?.[0] ?? (key && !keyValid ? 'Start with a letter; use letters, numbers and underscores.' : undefined)}
        hint="Short identifier used in links."
      />
      <TextField label="Description" value={description} onChangeText={setDescription} multiline error={errors.description?.[0]} />
      <SwitchField
        label="Private"
        hint={isPrivate ? 'Only workspace members can see it.' : 'Anyone can see it. Public projects can hold public repositories.'}
        value={isPrivate}
        onValueChange={setPrivate}
      />
      {errors.__all__?.[0] ? (
        <Text color="danger" accessibilityLiveRegion="polite">
          {errors.__all__[0]}
        </Text>
      ) : null}
      <Button title={project ? 'Save' : 'Create project'} onPress={() => void save()} loading={busy} disabled={!name.trim() || !keyValid} />
    </>
  );
}

const styles = StyleSheet.create({
  header: { padding: space.lg, gap: space.md },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
});
