import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useApiQuery } from '@/api/hooks';
import type { Account, Repository } from '@/api/models';
import { useClient, useSession } from '@/auth/session-provider';
import { plural } from '@/lib/format';
import { links } from '@/lib/links';
import { Button, ErrorState, hapticSuccess, InlineError, Loading, Row, Screen, Section, sfSymbol, showError, space, SwitchField, Text, TextField } from '@/ui';
import { DiffView } from '@/ui/rich';
import { BranchField, ReviewersField } from '../components/editor-fields';
import { Sheet } from '../components/sheet';
import { createPullRequest, defaultsFrom, DuplicatePullRequest, findOpenPullRequest } from '../draft';
import { refreshLists, repoPath, useBranchCommits, useBranchDiff, useBranchDiffStat, useDefaultReviewers, type RepoCoords } from '../queries';
import { useRepoRoute } from '../route';
import { useUnsavedChanges } from '../unsaved';

export function CreatePullRequest() {
  const repo = useRepoRoute();
  const router = useRouter();
  const { source } = useLocalSearchParams<{ source?: string }>();
  const repository = useApiQuery(['repository', repo.workspace, repo.repo], (client, signal) => client.get<Repository>(repoPath(repo), { signal }));
  return (
    <>
      <Stack.Screen options={{ title: 'New pull request' }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon={sfSymbol('close')} accessibilityLabel="Close" onPress={() => router.back()} />
      </Stack.Toolbar>
      <Screen>
        {repository.data ? (
          <CreateForm repo={repo} initialSource={source ?? null} initialDestination={repository.data.mainbranch?.name ?? null} />
        ) : repository.error ? (
          <ErrorState error={repository.error} onRetry={() => void repository.refetch()} />
        ) : (
          <Loading />
        )}
      </Screen>
    </>
  );
}

function CreateForm({ repo, initialSource, initialDestination }: { repo: RepoCoords; initialSource: string | null; initialDestination: string | null }) {
  const client = useClient();
  const queryClient = useQueryClient();
  const router = useRouter();
  const { user } = useSession();
  const [source, setSource] = useState(initialSource === initialDestination ? null : initialSource);
  const [destination, setDestination] = useState(initialDestination);
  // Null until edited, so the suggestions keep following the chosen branches.
  const [title, setTitle] = useState<string | null>(null);
  const [description, setDescription] = useState<string | null>(null);
  const [reviewers, setReviewers] = useState<Account[] | null>(null);
  const [draft, setDraft] = useState(false);
  const [closeSourceBranch, setCloseSourceBranch] = useState(false);
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);

  const commits = useBranchCommits(repo, source, destination);
  const stat = useBranchDiffStat(repo, source, destination);
  const defaultReviewers = useDefaultReviewers(repo);
  const same = !!source && source === destination;
  const ready = !!source && !!destination && !same;
  const duplicate = useApiQuery(
    ['pull-request-draft', repo.workspace, repo.repo, source, destination, 'duplicate'],
    (c, signal) => findOpenPullRequest(c, repo, source!, destination!, signal),
    { enabled: ready, staleTime: 0 },
  );

  const nothing = commits.data?.values.length === 0;
  const suggested = source && commits.data && !nothing ? defaultsFrom(source, commits.data.values) : { title: '', description: '' };
  const values = {
    title: title ?? suggested.title,
    description: description ?? suggested.description,
    // You can't review your own pull request, even as a default reviewer.
    reviewers: reviewers ?? defaultReviewers.data?.filter((r) => r.uuid !== user.uuid) ?? [],
  };
  const blocked = !ready || nothing || !!duplicate.data || !values.title.trim();

  // Picking branches again is easy, so only what was written or chosen on top of that counts.
  const release = useUnsavedChanges(title !== null || description !== null || reviewers !== null, 'Discard this pull request?');
  const openExisting = (id: number) => router.replace(links.pullRequest(repo, id));
  const submit = async () => {
    setSaving(true);
    try {
      const pr = await createPullRequest(client, repo, { ...values, source: source!, destination: destination!, draft, closeSourceBranch });
      void refreshLists(queryClient, repo.workspace);
      hapticSuccess();
      release();
      openExisting(pr.id);
    } catch (error) {
      setSaving(false);
      if (error instanceof DuplicatePullRequest) void duplicate.refetch();
      showError("Couldn't create the pull request", error);
    }
  };

  const more = commits.data?.next ? '+' : '';
  const lines = stat.data && { added: stat.data.reduce((n, f) => n + f.lines_added, 0), removed: stat.data.reduce((n, f) => n + f.lines_removed, 0) };
  return (
    <>
      <Section title="Branches">
        <BranchField repo={repo} label="From" value={source} onChange={setSource} />
        <BranchField repo={repo} label="Into" value={destination} onChange={setDestination} />
      </Section>
      {same ? <Notice text="Choose two different branches." /> : null}
      {ready && nothing ? <Notice text={`There is nothing to merge: ${destination} already has every commit on ${source}.`} /> : null}
      {duplicate.data ? (
        <Section title="Already open" footer="These branches already have a pull request. Push to the source branch to update it.">
          <Row leading="pullRequest" title={duplicate.data.title} subtitle={`#${duplicate.data.id}`} trailing="Open" onPress={() => openExisting(duplicate.data!.id)} />
        </Section>
      ) : null}
      {commits.isError ? <InlineError error={commits.error} onRetry={() => void commits.refetch()} /> : null}
      {ready && commits.isPending ? <Loading label="Comparing branches" /> : null}
      {ready && commits.data && !nothing ? (
        <Section>
          <Row
            leading="file"
            title="Preview changes"
            subtitle={[plural(commits.data.values.length, 'commit').replace(/^\d+/, (n) => n + more), stat.data && plural(stat.data.length, 'file'), lines && `+${lines.added} −${lines.removed}`].filter(Boolean).join(', ')}
            onPress={() => setPreviewing(true)}
          />
        </Section>
      ) : null}
      <TextField label="Title" value={values.title} onChangeText={setTitle} maxLength={255} />
      <TextField label="Description" hint="Markdown works here." value={values.description} onChangeText={setDescription} multiline />
      {defaultReviewers.isError ? <InlineError error={defaultReviewers.error} onRetry={() => void defaultReviewers.refetch()} /> : null}
      <ReviewersField
        workspace={repo.workspace}
        authorUuid={user.uuid}
        value={values.reviewers}
        onChange={setReviewers}
        footer={reviewers === null && values.reviewers.length ? 'These are the default reviewers for this repository.' : undefined}
      />
      <View>
        <SwitchField label="Create as draft" hint="Drafts can't be merged until you mark them as ready." value={draft} onValueChange={setDraft} />
        <SwitchField label="Delete source branch after merging" value={closeSourceBranch} onValueChange={setCloseSourceBranch} />
      </View>
      <Button title={draft ? 'Create draft' : 'Create pull request'} loading={saving} disabled={blocked || defaultReviewers.isPending} onPress={() => void submit()} />
      <Sheet visible={previewing} title={`${source} into ${destination}`} onClose={() => setPreviewing(false)}>
        <Preview repo={repo} source={source!} destination={destination!} />
      </Sheet>
    </>
  );
}

function Notice({ text }: { text: string }) {
  return (
    <Text color="warning" accessibilityLiveRegion="polite" style={styles.notice}>
      {text}
    </Text>
  );
}
function Preview({ repo, source, destination }: { repo: RepoCoords; source: string; destination: string }) {
  const diff = useBranchDiff(repo, source, destination);
  if (diff.isError) return <ErrorState error={diff.error} onRetry={() => void diff.refetch()} />;
  return diff.data === undefined ? <Loading /> : <DiffView diff={diff.data} />;
}
const styles = StyleSheet.create({ notice: { paddingHorizontal: space.xs } });
