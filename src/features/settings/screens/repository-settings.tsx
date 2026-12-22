import { Stack } from 'expo-router';

import { useApiQuery } from '@/api/hooks';
import { links } from '@/lib/links';
import { confirm, InlineError, Row, Screen, Section, SwitchField, space } from '@/ui';
import { View } from 'react-native';
import { useAction } from '../api';
import { AdminGate } from '../gate';
import { apiPath, scopeKey, scopeName, settingsHref, useScope, type Scope } from '../scope';
import type { OverrideSettings } from '../types';

export default function RepositorySettings() {
  const scope = useScope();
  if (scope.kind !== 'repo') return null;
  return (
    <>
      <Stack.Screen options={{ title: 'Repository settings' }} />
      <AdminGate scope={scope}>
        <Menu scope={scope} />
      </AdminGate>
    </>
  );
}

function Menu({ scope }: { scope: Extract<Scope, { kind: 'repo' }> }) {
  return (
    <Screen>
      <Section title="Access" footer="Who can see and change this repository's code.">
        <Row title="Permissions" leading="people" href={settingsHref(scope, 'permissions')} />
        <Row title="Access keys" leading="key" href={settingsHref(scope, 'access-keys')} />
      </Section>
      <Section title="Branches and pull requests">
        <Row title="Branch restrictions" leading="lock" href={settingsHref(scope, 'branch-restrictions')} />
        <Row title="Branching model" leading="branch" href={settingsHref(scope, 'branching-model')} />
        <Row title="Default reviewers" leading="pullRequest" href={settingsHref(scope, 'default-reviewers')} />
      </Section>
      <Section title="Automation">
        <Row title="Webhooks" leading="webhook" href={settingsHref(scope, 'webhooks')} />
        <Row title="Pipelines settings" leading="pipeline" href={links.pipelineSettings(scope)} />
      </Section>
      <MergeStrategyInheritance scope={scope} />
    </Screen>
  );
}

function MergeStrategyInheritance({ scope }: { scope: Extract<Scope, { kind: 'repo' }> }) {
  const key = ['override-settings', ...scopeKey(scope)];
  const url = `${apiPath(scope)}/override-settings`;
  const query = useApiQuery(key, (client, signal) => client.get<OverrideSettings>(url, { signal }));
  const save = useAction("Couldn't change inheritance", (client, inherit: boolean) => client.put(url, { default_merge_strategy: inherit }), [key]);
  if (query.error) return <InlineError error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return null;
  const change = async (inherit: boolean) => {
    const ok = await confirm({
      title: inherit ? 'Use the project’s merge strategy?' : 'Stop inheriting the merge strategy?',
      message: inherit
        ? `${scopeName(scope)} will follow its project's default merge strategy, replacing its own.`
        : `${scopeName(scope)} will keep its own default merge strategy and no longer follow the project's.`,
      action: inherit ? 'Inherit' : 'Stop inheriting',
    });
    if (ok) save.mutate(inherit);
  };
  return (
    <Section title="Inheritance">
      <View style={{ paddingHorizontal: space.lg, paddingVertical: space.sm }}>
        <SwitchField
          label="Inherit default merge strategy"
          hint="Use the project's setting"
          value={query.data.default_merge_strategy}
          onValueChange={(v) => void change(v)}
          disabled={save.isPending}
        />
      </View>
    </Section>
  );
}
