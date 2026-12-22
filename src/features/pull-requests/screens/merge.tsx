import { useQueryClient } from '@tanstack/react-query';
import { Stack, useRouter, type Href } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { MergeStrategy, PullRequest } from '@/api/models';
import { useClient } from '@/auth/session-provider';
import { repoKey } from '@/features/repositories/api';
import { plural } from '@/lib/format';
import { Button, confirm, ErrorState, hapticSuccess, Icon, InlineError, Loading, Row, Screen, Section, sfSymbol, showError, space, SwitchField, Text, TextField, type ColorToken, type IconName } from '@/ui';
import { explainCheck, type ExplainedCheck } from '../checks';
import { allowedStrategies, defaultMergeMessage, findQueue, mergePullRequest, STRATEGIES, writesMessage } from '../merge';
import { afterChange, refuseIfMoved } from '../mutations';
import { keys, useMergeChecks, usePullRequest } from '../queries';
import { screenHref, usePullRequestRoute } from '../route';
import type { PullRequestRef } from '../types';

export function MergePullRequest() {
  const ref = usePullRequestRoute();
  const router = useRouter();
  const query = usePullRequest(ref);
  return (
    <>
      <Stack.Screen options={{ title: 'Merge' }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button icon={sfSymbol('close')} accessibilityLabel="Close" onPress={() => router.back()} />
      </Stack.Toolbar>
      <Screen onRefresh={query.refetch}>
        {query.data ? <MergeForm pullRequest={ref} pr={query.data} /> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : <Loading />}
      </Screen>
    </>
  );
}

function MergeForm({ pullRequest, pr }: { pullRequest: PullRequestRef; pr: PullRequest }) {
  const client = useClient();
  const queryClient = useQueryClient();
  const router = useRouter();
  const checks = useMergeChecks(pullRequest);
  const queue = findQueue(checks.data);
  const queued = queue?.state === 'ACTIVE';
  const { options, initial } = allowedStrategies(pr, queued);
  const [chosen, setChosen] = useState<MergeStrategy | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [closeSourceBranch, setCloseSourceBranch] = useState(pr.close_source_branch ?? false);
  const [progress, setProgress] = useState<'idle' | 'merging' | 'waiting'>('idle');
  // `pr` can refresh underneath the form without anyone noticing.
  const [seen, setSeen] = useState(pr);
  const waiting = useRef<AbortController | null>(null);
  // Leaving stops the polling, not the merge.
  useEffect(() => () => waiting.current?.abort(), []);

  const strategy = chosen && options.includes(chosen) ? chosen : initial;
  const explained = checks.data?.map(explainCheck) ?? [];
  const blocking = explained.filter((c) => c.outcome === 'blocking');
  const advisory = explained.filter((c) => c.outcome === 'warning' || c.outcome === 'waiting');
  const passed = explained.filter((c) => c.outcome === 'passed');
  const busy = progress !== 'idle';
  const { branch } = pr.destination;

  const merge = async () => {
    const sure = await confirm({
      title: queued ? 'Add to the merge queue?' : `Merge into ${branch.name}?`,
      message: [
        queued ? `It merges into ${branch.name} when its turn comes.` : '',
        advisory.length ? `${plural(advisory.length, 'check')} ${advisory.length === 1 ? 'has' : 'have'} not passed.` : '',
        closeSourceBranch ? `${pr.source.branch.name} will be deleted.` : '',
      ]
        .filter(Boolean)
        .join(' '),
      action: queued ? 'Add to queue' : 'Merge',
    });
    if (!sure) return;
    const controller = new AbortController();
    waiting.current = controller;
    setProgress('merging');
    try {
      await refuseIfMoved(client, queryClient, pullRequest, seen);
      const outcome = await mergePullRequest(
        client,
        pullRequest,
        { strategy, message: writesMessage(strategy) && message?.trim() ? message : undefined, closeSourceBranch },
        { signal: controller.signal, onWaiting: () => setProgress('waiting') },
      );
      await afterChange(queryClient, pullRequest, { stillWaiting: outcome.status === 'unfinished' });
      // New commits on the destination, and maybe one branch fewer.
      void queryClient.invalidateQueries({ queryKey: repoKey(pullRequest) });
      if (outcome.status === 'unfinished') {
        showError('Still merging', new Error('Bitbucket is taking longer than usual. It may still finish, so check again in a few minutes before retrying.'));
      } else {
        hapticSuccess();
      }
      if (!controller.signal.aborted) router.back();
    } catch (error) {
      void afterChange(queryClient, pullRequest, { stillWaiting: true });
      if (controller.signal.aborted) return;
      setProgress('idle');
      setSeen(queryClient.getQueryData<PullRequest>(keys.detail(pullRequest)) ?? seen);
      showError(queued ? "Couldn't add to the queue" : "Couldn't merge", error);
    }
  };

  if (busy) {
    return (
      <View style={styles.progress} accessibilityLiveRegion="polite">
        <Loading label="Merging" />
        <Text variant="heading">{queued ? 'Adding to the queue' : 'Merging'}</Text>
        {progress === 'waiting' ? (
          <Text color="textMuted" style={styles.center}>
            Bitbucket is still working on it. You can close this; it carries on without the app.
          </Text>
        ) : null}
      </View>
    );
  }
  return (
    <>
      <View style={styles.intro}>
        <Text variant="title">{pr.title}</Text>
        <Text color="textMuted">
          {pr.source.branch.name} into {branch.name}
        </Text>
      </View>
      {checks.isPending ? <Loading label="Checking whether this can merge" /> : null}
      {checks.isError ? (
        <Section title="Merge checks" footer="You can still try to merge. Bitbucket checks again.">
          <InlineError error={checks.error} onRetry={() => void checks.refetch()} />
        </Section>
      ) : null}
      {blocking.length ? <Checks title="Fix before merging" checks={blocking} pullRequest={pullRequest} /> : null}
      {advisory.length ? <Checks title="Not passed yet" footer="These are only warnings here. They won't stop the merge." checks={advisory} pullRequest={pullRequest} /> : null}
      {passed.length ? <Passed checks={passed} /> : null}
      {!blocking.length && !checks.isPending ? (
        <>
          <Section title="How to merge" footer={options.length === 1 ? `This is the only way ${branch.name} allows.` : undefined}>
            {options.map((option) => (
              <Row
                key={option}
                title={STRATEGIES[option].title}
                subtitle={STRATEGIES[option].detail}
                trailing={option === strategy ? <Icon name="check" color="accent" size={18} /> : undefined}
                accessibilityLabel={`${STRATEGIES[option].title}. ${STRATEGIES[option].detail}${option === strategy ? ' Selected.' : ''}`}
                onPress={() => setChosen(option)}
              />
            ))}
          </Section>
          {writesMessage(strategy) ? (
            <TextField
              label="Commit message"
              hint={message === null ? 'If you leave this as it is, Bitbucket adds who approved.' : undefined}
              value={message ?? defaultMergeMessage(pr)}
              onChangeText={setMessage}
              multiline
            />
          ) : null}
          <SwitchField label="Delete source branch" hint={pr.source.branch.name} value={closeSourceBranch} onValueChange={setCloseSourceBranch} />
          <Button icon="merge" title={queued ? 'Add to merge queue' : 'Merge'} onPress={() => void merge()} />
        </>
      ) : null}
      {blocking.length ? <Button kind="secondary" icon="refresh" title="Check again" loading={checks.isFetching} onPress={() => void checks.refetch()} /> : null}
    </>
  );
}

const OUTCOMES: Record<ExplainedCheck['outcome'], { icon: IconName; color: ColorToken }> = {
  blocking: { icon: 'declined', color: 'danger' },
  warning: { icon: 'error', color: 'warning' },
  waiting: { icon: 'schedule', color: 'info' },
  passed: { icon: 'approved', color: 'success' },
};
function Checks({ title, footer, checks, pullRequest }: { title: string; footer?: string; checks: ExplainedCheck[]; pullRequest: PullRequestRef }) {
  const router = useRouter();
  const fixes: Partial<Record<NonNullable<ExplainedCheck['fix']>, () => void>> = {
    // The sheet covers the pull request, where tasks and builds are, so closing it is the way there.
    conflicts: () => router.replace(screenHref(pullRequest, 'conflicts') as Href),
    tasks: () => router.back(),
    builds: () => router.back(),
  };
  return (
    <Section title={title} footer={footer}>
      {checks.map((check, i) => (
        <Row
          key={i}
          leading={<Icon {...{ name: OUTCOMES[check.outcome].icon, color: OUTCOMES[check.outcome].color }} />}
          title={check.title}
          subtitle={check.detail}
          trailing={check.fix && fixes[check.fix] ? <Icon name="chevron" size={13} /> : undefined}
          onPress={check.fix && fixes[check.fix]}
        />
      ))}
    </Section>
  );
}
function Passed({ checks }: { checks: ExplainedCheck[] }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <Section>
      <Row leading={<Icon name="approved" color="success" />} title={`${plural(checks.length, 'check')} passed`} trailing={expanded ? 'Hide' : 'Show'} onPress={() => setExpanded(!expanded)} />
      {expanded ? checks.map((c, i) => <Row key={i} title={c.title} subtitle={c.detail} />) : null}
    </Section>
  );
}

const styles = StyleSheet.create({
  intro: { gap: space.xs },
  progress: { alignItems: 'center', paddingVertical: space.xxl, gap: space.md },
  center: { textAlign: 'center' },
});
