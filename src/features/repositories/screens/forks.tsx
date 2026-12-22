import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { usePagedQuery } from '@/api/hooks';
import { repoCoords, type Repository } from '@/api/models';
import { useClient } from '@/auth/session-provider';
import { timeAgo } from '@/lib/format';
import { links, type RepoRef } from '@/lib/links';
import { Button, confirm, hapticSuccess, PagedList, Row, Screen, showError, space, SwitchField, Text, TextField } from '@/ui';
import { useCurrentWorkspace } from '@/workspace/current-workspace';
import { repoKey, repoPath, waitForFork } from '../api';
import { SelectField } from '../components/select-field';
import { Sheet } from '../components/sheet';
import { NAME_NEEDS_LATIN, slugify } from '../files';
import { useInvalidateRepository, useProjects, useRepoRoute, useRepository } from '../hooks';

export function ForksScreen() {
  const { id } = useRepoRoute();
  const repository = useRepository(id);
  const [forking, setForking] = useState(false);
  const forks = usePagedQuery<Repository>([...repoKey(id), 'forks'], `${repoPath(id)}/forks`, { pagelen: 30, sort: '-updated_on' });
  const disabled = repository.data?.fork_policy === 'no_forks';
  return (
    <>
      <Stack.Screen options={{ title: 'Forks' }} />
      <PagedList
        result={forks}
        keyExtractor={(r) => r.uuid}
        empty={{ title: 'No forks', message: 'Nobody has forked this repository yet.', icon: 'fork' }}
        ListHeaderComponent={
          <View style={styles.header}>
            <Button kind="secondary" title="Fork this repository" icon="fork" disabled={!repository.data || disabled} onPress={() => setForking(true)} />
            {disabled ? (
              <Text variant="caption" color="textMuted">
                Forking is turned off for this repository.
              </Text>
            ) : null}
          </View>
        }
        renderItem={(r) => (
          <Row title={r.full_name} subtitle={r.description} leading="fork" trailing={timeAgo(r.updated_on)} href={links.repo(repoCoords(r))} />
        )}
      />
      <Sheet visible={forking} title="Fork repository" onClose={() => setForking(false)}>
        {repository.data ? <ForkForm id={id} source={repository.data} onDone={() => setForking(false)} /> : null}
      </Sheet>
    </>
  );
}

function ForkForm({ id, source, onDone }: { id: RepoRef; source: Repository; onDone: () => void }) {
  const client = useClient();
  const invalidate = useInvalidateRepository(id);
  const { workspaces, workspace: current } = useCurrentWorkspace();
  const [chosen, setChosen] = useState<string>();
  const workspace = chosen ?? current;
  const projects = useProjects(workspace);
  const [chosenProject, setProject] = useState<string>();
  const project = projects.data?.find((p) => p.key === chosenProject) ?? projects.data?.[0];
  const [name, setName] = useState(source.name);
  const [isPrivate, setPrivate] = useState(source.is_private);
  const [saving, setSaving] = useState(false);
  const mustBePrivate = !!project?.is_private;
  const slug = slugify(name);
  const clashes = workspace === id.workspace && slug === id.repo;

  const submit = async () => {
    if (source.is_private && !isPrivate && !mustBePrivate) {
      const ok = await confirm({
        title: 'Create a public fork?',
        message: `${source.full_name} is private. Anyone on the internet will be able to read the fork, including its full history.`,
        action: 'Create public fork',
        destructive: true,
      });
      if (!ok) return;
    }
    setSaving(true);
    try {
      const fork = await client.post<Repository>(`${repoPath(id)}/forks`, {
        name: name.trim(),
        workspace: { slug: workspace },
        is_private: isPrivate || mustBePrivate,
        ...(project ? { project: { key: project.key } } : {}),
      });
      await waitForFork(client, repoCoords(fork));
      hapticSuccess();
      onDone();
      router.push(links.repo(repoCoords(fork)));
      void invalidate();
    } catch (error) {
      showError("Couldn't fork", error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Screen>
      <SelectField
        label="Workspace"
        value={workspace}
        options={workspaces.map((w) => ({ value: w.workspace.slug, label: w.workspace.slug }))}
        onChange={setChosen}
      />
      <TextField
        label="Name"
        value={name}
        onChangeText={setName}
        autoCapitalize="none"
        autoCorrect={false}
        hint={`${workspace}/${slug}`}
        error={clashes ? 'A fork in the same workspace needs a different name' : name.trim() && !slug ? NAME_NEEDS_LATIN : undefined}
      />
      {projects.data?.length ? (
        <SelectField
          label="Project"
          value={project?.key}
          options={projects.data.map((p) => ({ value: p.key, label: p.name, detail: p.key }))}
          onChange={setProject}
        />
      ) : null}
      <SwitchField
        label="Private"
        hint={mustBePrivate ? 'This project only holds private repositories' : undefined}
        value={isPrivate || mustBePrivate}
        onValueChange={setPrivate}
        disabled={mustBePrivate}
      />
      <Button title="Create fork" onPress={() => void submit()} loading={saving} disabled={!slug || clashes || !workspace} />
    </Screen>
  );
}

const styles = StyleSheet.create({ header: { padding: space.lg, gap: space.sm } });
