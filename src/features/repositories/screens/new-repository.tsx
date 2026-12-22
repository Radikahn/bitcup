import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { path } from '@/api/client';
import { ApiError } from '@/api/errors';
import { repoCoords, type Repository } from '@/api/models';
import { useClient } from '@/auth/session-provider';
import { links } from '@/lib/links';
import { Button, EmptyState, hapticSuccess, Loading, Screen, showError, SwitchField, Text, TextField } from '@/ui';
import { useCurrentWorkspace } from '@/workspace/current-workspace';
import { commitChange } from '../commit-changes';
import { SelectField } from '../components/select-field';
import { NAME_NEEDS_LATIN, slugify } from '../files';
import { useProjects } from '../hooks';

export function NewRepositoryScreen() {
  const params = useLocalSearchParams<{ workspace?: string }>();
  const client = useClient();
  const queryClient = useQueryClient();
  const { workspaces, workspace: current, query } = useCurrentWorkspace();
  const [chosen, setWorkspace] = useState(params.workspace);
  const workspace = chosen ?? current;
  const projects = useProjects(workspace);
  const [chosenProject, setProject] = useState<string>();
  // Some workspaces refuse a repository without a project, so one is always sent.
  const project = projects.data?.find((p) => p.key === chosenProject) ?? projects.data?.[0];
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPrivate, setPrivate] = useState(true);
  const [readme, setReadme] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [saving, setSaving] = useState(false);
  const slug = slugify(name);
  const mustBePrivate = !!project?.is_private;

  const create = async () => {
    setSaving(true);
    setFieldErrors({});
    try {
      const repo = await client.post<Repository>(path`/repositories/${workspace!}/${slug}`, {
        scm: 'git',
        name: name.trim(),
        description,
        is_private: isPrivate || mustBePrivate,
        ...(project ? { project: { key: project.key } } : {}),
      });
      const id = repoCoords(repo);
      if (readme) {
        const content = `# ${repo.name}\n${description ? `\n${description}\n` : ''}`;
        // The repository exists now, so a failed README shouldn't look like a failed create.
        await commitChange(client, id, { message: 'Add README', branch: 'main', files: { 'README.md': content } }).catch((error) =>
          showError('Created, but without a README', error),
        );
      }
      hapticSuccess();
      router.replace(links.repo(id));
      void queryClient.invalidateQueries({ queryKey: ['repositories'] });
    } catch (error) {
      if (error instanceof ApiError) setFieldErrors(error.fields);
      showError("Couldn't create the repository", error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: 'New repository' }} />
      <Screen>
        {!workspace ? (
          query.isPending ? (
            <Loading />
          ) : (
            <EmptyState title="No workspaces" message="You need a workspace to create a repository." icon="workspace" />
          )
        ) : (
          <>
            {workspaces.length > 1 ? (
              <SelectField
                label="Workspace"
                value={workspace}
                options={workspaces.map((w) => ({ value: w.workspace.slug, label: w.workspace.slug }))}
                onChange={(value) => {
                  setWorkspace(value);
                  setProject(undefined);
                }}
              />
            ) : null}
            <TextField
              label="Name"
              value={name}
              onChangeText={setName}
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              hint={slug ? `${workspace}/${slug}` : undefined}
              error={fieldErrors.name?.[0] ?? (name.trim() && !slug ? NAME_NEEDS_LATIN : undefined)}
            />
            <TextField label="Description (optional)" value={description} onChangeText={setDescription} multiline />
            {projects.data?.length ? (
              <SelectField
                label="Project"
                value={project?.key}
                options={projects.data.map((p) => ({ value: p.key, label: p.name, detail: p.key }))}
                onChange={setProject}
              />
            ) : projects.error ? (
              <Text variant="caption" color="danger">
                Couldn&apos;t load projects: {projects.error.message}
              </Text>
            ) : null}
            <SwitchField
              label="Private"
              hint={mustBePrivate ? 'This project only holds private repositories' : undefined}
              value={isPrivate || mustBePrivate}
              onValueChange={setPrivate}
              disabled={mustBePrivate}
            />
            <SwitchField label="Add a README" value={readme} onValueChange={setReadme} />
            <Button title="Create repository" onPress={() => void create()} loading={saving} disabled={!slug || projects.isPending} />
          </>
        )}
      </Screen>
    </>
  );
}
