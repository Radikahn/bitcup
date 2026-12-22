import { useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ApiError } from '@/api/errors';
import { repoCoords, type Repository } from '@/api/models';
import { useClient } from '@/auth/session-provider';
import { links, type RepoRef } from '@/lib/links';
import { Button, confirm, ErrorState, hapticSuccess, Loading, Screen, showError, space, SwitchField, Text, TextField } from '@/ui';
import { repoKey, repoPath } from '../api';
import { RefPicker } from '../components/ref-picker';
import { SelectField } from '../components/select-field';
import { NAME_NEEDS_LATIN, slugify } from '../files';
import { useProjects, useRepoRoute, useRepository } from '../hooks';

const FORK_POLICIES = [
  { value: 'allow_forks', label: 'Anyone can fork' },
  { value: 'no_public_forks', label: 'Only private forks' },
  { value: 'no_forks', label: 'No forking' },
];

export function EditRepositoryScreen() {
  const { id } = useRepoRoute();
  const repository = useRepository(id);
  return (
    <>
      <Stack.Screen options={{ title: 'Edit details' }} />
      <Screen>
        {repository.data ? (
          <Form id={id} repo={repository.data} />
        ) : repository.error ? (
          <ErrorState error={repository.error} onRetry={() => void repository.refetch()} />
        ) : (
          <Loading />
        )}
      </Screen>
    </>
  );
}

/** Bitbucket mistakes the repository for a clash with itself in both of these cases. */
const SAME_URL = 'Bitbucket only accepts a new name that also changes the URL. Choose another name, or keep the current one.';
const UNEDITABLE_NAME =
  "Bitbucket can't update a repository while its name has accented letters, other scripts or emoji. Choose a name without them to save your changes.";

function Form({ id, repo }: { id: RepoRef; repo: Repository }) {
  const client = useClient();
  const queryClient = useQueryClient();
  const projects = useProjects(id.workspace);
  const [initial] = useState(repo);
  const [name, setName] = useState(initial.name);
  const [description, setDescription] = useState(initial.description ?? '');
  const [language, setLanguage] = useState(initial.language ?? '');
  const [isPrivate, setPrivate] = useState(initial.is_private);
  const [projectKey, setProject] = useState(initial.project?.key);
  const [forkPolicy, setForkPolicy] = useState<string>(initial.fork_policy ?? 'no_public_forks');
  const [mainBranch, setMainBranch] = useState(initial.mainbranch?.name);
  const [confirmation, setConfirmation] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<'save' | 'delete' | null>(null);

  const mustBePrivate = !!projects.data?.find((p) => p.key === projectKey)?.is_private;
  const slug = slugify(name);
  const moves = name.trim() !== initial.name && slug !== id.repo;

  /** Everything under the old name is gone, so leave all of it. */
  const leave = () => {
    router.dismissAll();
    void queryClient.invalidateQueries({ queryKey: ['repositories'] });
  };

  const save = async () => {
    if (moves) {
      const ok = await confirm({
        title: 'Change the repository URL?',
        message: `It becomes ${id.workspace}/${slug}. Existing clones and links will stop working.`,
        action: 'Rename',
        destructive: true,
      });
      if (!ok) return;
    }
    if (initial.is_private && !isPrivate && !mustBePrivate) {
      const ok = await confirm({
        title: `Make ${id.repo} public?`,
        message: "Anyone on the internet will be able to read its code, history and pull requests. Copies made while it's public can't be taken back.",
        action: 'Make public',
        destructive: true,
      });
      if (!ok) return;
    }
    setBusy('save');
    setFieldErrors({});
    try {
      // Only what was changed here: sending the rest would put back what someone else has since
      // changed, such as making a repository public again without asking.
      const hidden = isPrivate || mustBePrivate;
      const saved = await client.put<Repository>(repoPath(id), {
        ...(name.trim() !== initial.name ? { name: name.trim() } : {}),
        ...(description !== (initial.description ?? '') ? { description } : {}),
        ...(language !== (initial.language ?? '') ? { language } : {}),
        ...(hidden !== initial.is_private ? { is_private: hidden, fork_policy: hidden ? forkPolicy : 'allow_forks' } : {}),
        ...(hidden && initial.is_private && forkPolicy !== initial.fork_policy ? { fork_policy: forkPolicy } : {}),
        ...(projectKey && projectKey !== initial.project?.key ? { project: { key: projectKey } } : {}),
        ...(mainBranch && mainBranch !== initial.mainbranch?.name ? { mainbranch: { name: mainBranch } } : {}),
      });
      hapticSuccess();
      const next = repoCoords(saved);
      if (next.repo !== id.repo) {
        leave();
        router.push(links.repo(next));
      } else {
        await queryClient.invalidateQueries({ queryKey: repoKey(id) });
        void queryClient.invalidateQueries({ queryKey: ['repositories'] });
        router.back();
      }
    } catch (error) {
      const refused = error instanceof ApiError && slug === id.repo && /already has a repository with this name/.test(error.message);
      if (error instanceof ApiError && !refused) setFieldErrors(error.fields);
      showError("Couldn't save", refused ? new Error(name.trim() === initial.name ? UNEDITABLE_NAME : SAME_URL) : error);
    } finally {
      setBusy(null);
    }
  };

  const destroy = async () => {
    const ok = await confirm({
      title: `Delete ${repo.full_name}?`,
      message: 'The code, pull requests and pipelines are deleted for everyone. This cannot be undone.',
      action: 'Delete repository',
      destructive: true,
    });
    if (!ok) return;
    setBusy('delete');
    try {
      await client.delete(repoPath(id));
      hapticSuccess();
      leave();
      queryClient.removeQueries({ queryKey: repoKey(id) });
    } catch (error) {
      showError("Couldn't delete the repository", error);
      setBusy(null);
    }
  };

  return (
    <>
      <TextField
        label="Name"
        value={name}
        onChangeText={setName}
        autoCorrect={false}
        hint={moves && slug ? `The URL will change to ${id.workspace}/${slug}` : undefined}
        error={fieldErrors.name?.[0] ?? (moves && name.trim() && !slug ? NAME_NEEDS_LATIN : undefined)}
      />
      <TextField label="Description" value={description} onChangeText={setDescription} multiline />
      <TextField label="Language" value={language} onChangeText={(v) => setLanguage(v.toLowerCase())} autoCapitalize="none" autoCorrect={false} />
      {projects.data?.length ? (
        <SelectField
          label="Project"
          value={projectKey}
          options={projects.data.map((p) => ({ value: p.key, label: p.name, detail: p.key }))}
          onChange={setProject}
        />
      ) : null}
      {initial.size ? (
        <View style={styles.field}>
          <Text variant="caption" color="textMuted">
            Main branch
          </Text>
          <RefPicker repo={id} label="Main branch" value={mainBranch} onSelect={setMainBranch} branchesOnly />
        </View>
      ) : null}
      <SwitchField
        label="Private"
        hint={mustBePrivate ? 'This project only holds private repositories' : undefined}
        value={isPrivate || mustBePrivate}
        onValueChange={setPrivate}
        disabled={mustBePrivate}
      />
      {/* Public repositories must allow forks. */}
      {isPrivate || mustBePrivate ? (
        <SelectField label="Forking" value={forkPolicy} options={FORK_POLICIES} onChange={setForkPolicy} />
      ) : null}
      <Button title="Save changes" onPress={() => void save()} loading={busy === 'save'} disabled={(moves && !slug) || !!busy} />

      <View style={styles.danger}>
        <Text variant="heading" accessibilityRole="header">
          Delete repository
        </Text>
        <Text color="textMuted">Type {id.repo} to confirm. This can&apos;t be undone.</Text>
        <TextField label="Repository name" value={confirmation} onChangeText={setConfirmation} autoCapitalize="none" autoCorrect={false} />
        <Button
          kind="danger"
          title="Delete repository"
          icon="delete"
          loading={busy === 'delete'}
          disabled={confirmation.trim() !== id.repo || !!busy}
          onPress={() => void destroy()}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  field: { gap: space.xs },
  danger: { gap: space.md, marginTop: space.xl },
});
