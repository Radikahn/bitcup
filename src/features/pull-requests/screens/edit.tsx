import { Stack, useRouter } from 'expo-router';
import { useState } from 'react';

import type { PullRequest } from '@/api/models';
import { Button, confirm, ErrorState, hapticSuccess, Loading, Screen, Section, sfSymbol, showError, SwitchField, TextField } from '@/ui';
import { BranchField, ReviewersField } from '../components/editor-fields';
import { ConflictingEdit, type Edits } from '../draft';
import { usePullRequestActions } from '../mutations';
import { usePullRequest } from '../queries';
import { usePullRequestRoute } from '../route';
import type { PullRequestRef } from '../types';
import { useUnsavedChanges } from '../unsaved';

export function EditPullRequest() {
  const ref = usePullRequestRoute();
  const router = useRouter();
  const query = usePullRequest(ref);
  return (
    <>
      <Stack.Screen options={{ title: 'Edit pull request' }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon={sfSymbol('close')} accessibilityLabel="Close" onPress={() => router.back()} />
      </Stack.Toolbar>
      <Screen>{query.data ? <EditForm pullRequest={ref} pr={query.data} /> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : <Loading />}</Screen>
    </>
  );
}

function EditForm({ pullRequest, pr }: { pullRequest: PullRequestRef; pr: PullRequest }) {
  const router = useRouter();
  const { save } = usePullRequestActions(pullRequest);
  const [title, setTitle] = useState(pr.title);
  const [description, setDescription] = useState(pr.description ?? '');
  const [destination, setDestination] = useState(pr.destination.branch.name);
  const [reviewers, setReviewers] = useState(pr.reviewers ?? []);
  const [closeSourceBranch, setCloseSourceBranch] = useState(pr.close_source_branch ?? false);
  const [saving, setSaving] = useState(false);
  const same = destination === pr.source.branch.name;
  // Compared with what the form opened with: `pr` can refresh underneath it, and only real edits are sent.
  const [original] = useState({ title, description, destination, reviewers, closeSourceBranch });
  const sameReviewers = reviewers.length === original.reviewers.length && reviewers.every((r) => original.reviewers.some((o) => o.uuid === r.uuid));
  const changes = {
    ...(title !== original.title ? { title } : {}),
    ...(description !== original.description ? { description } : {}),
    ...(destination !== original.destination ? { destination } : {}),
    ...(closeSourceBranch !== original.closeSourceBranch ? { closeSourceBranch } : {}),
    ...(sameReviewers ? {} : { reviewers }),
  };
  const release = useUnsavedChanges(Object.keys(changes).length > 0, 'Discard your changes?');
  const submit = async (from: Edits = original): Promise<void> => {
    setSaving(true);
    try {
      await save(changes, from);
      hapticSuccess();
      release();
      router.back();
    } catch (error) {
      setSaving(false);
      if (error instanceof ConflictingEdit) {
        const { field, latest } = error;
        const ok = await confirm({ title: `Replace the new ${field}?`, message: error.message, action: 'Replace', destructive: true });
        return ok ? submit({ ...from, [field]: latest[field] ?? '' }) : undefined;
      }
      showError("Couldn't save your changes", error);
    }
  };
  return (
    <>
      <TextField label="Title" value={title} onChangeText={setTitle} maxLength={255} error={title.trim() ? undefined : 'Give it a title.'} />
      <TextField label="Description" hint="Markdown works here." value={description} onChangeText={setDescription} multiline />
      <Section title="Destination" footer={same ? 'Choose a different branch from the source.' : undefined}>
        <BranchField repo={pullRequest} label="Into" value={destination} onChange={setDestination} />
      </Section>
      <ReviewersField workspace={pullRequest.workspace} authorUuid={pr.author?.uuid} value={reviewers} onChange={setReviewers} />
      <SwitchField label="Delete source branch after merging" value={closeSourceBranch} onValueChange={setCloseSourceBranch} />
      <Button title="Save" loading={saving} disabled={!title.trim() || same} onPress={() => void submit()} />
    </>
  );
}
