import { router, Stack } from 'expo-router';

import { links } from '@/lib/links';
import { confirm, ErrorState, Loading, Row, Screen, Section, SwitchField } from '@/ui';
import { usePipelinesSetup, useRepoRef } from '../api';
import { explain } from '../errors';
import { routes } from '../routes';
import { SetupNotice, useSetPipelinesEnabled } from '../setup-notice';

export function PipelineSettingsScreen() {
  const repo = useRepoRef();
  const setup = usePipelinesSetup(repo);
  const toggle = useSetPipelinesEnabled(repo);

  const onToggle = async (enabled: boolean) => {
    if (!enabled) {
      const ok = await confirm({
        title: 'Turn off Pipelines?',
        message: 'Pushes and schedules stop running anything. Past runs and variables are kept.',
        action: 'Turn off',
        destructive: true,
      });
      if (!ok) return;
    }
    toggle.mutate(enabled);
  };

  return (
    <Screen onRefresh={setup.refetch}>
      <Stack.Screen options={{ title: 'Pipeline settings' }} />
      {setup.error ? (
        <ErrorState error={explain(setup.error)} onRetry={() => void setup.refetch()} />
      ) : !setup.data ? (
        <Loading />
      ) : setup.data === 'enabled' ? (
        <SwitchField label="Pipelines" hint="On for this repository" value disabled={toggle.isPending} onValueChange={(v) => void onToggle(v)} />
      ) : (
        <SetupNotice repo={repo} setup={setup.data} />
      )}

      <Section title="Builds">
        <Row leading="key" title="Repository variables" href={routes.variables(repo)} />
        <Row leading="deploy" title="Deployment variables" subtitle="Set per environment" href={links.deployments(repo)} />
        <Row leading="schedule" title="Schedules" href={routes.schedules(repo)} />
        <Row leading="history" title="Caches" href={routes.caches(repo)} />
      </Section>
      <Section title="Infrastructure">
        <Row leading="pipeline" title="Runners" href={routes.runners(repo)} />
        <Row leading="lock" title="SSH keys and known hosts" href={routes.ssh(repo)} />
      </Section>
      <Section title="Workspace">
        <Row
          leading="workspace"
          title="Workspace variables and runners"
          subtitle={`Shared by every repository in ${repo.workspace}`}
          onPress={() => router.push(routes.workspaceSettings(repo.workspace))}
        />
      </Section>
    </Screen>
  );
}
