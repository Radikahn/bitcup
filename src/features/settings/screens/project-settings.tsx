import { Stack } from 'expo-router';

import { Row, Screen, Section } from '@/ui';
import { AdminGate } from '../gate';
import { settingsHref, useScope } from '../scope';

export default function ProjectSettings() {
  const scope = useScope();
  if (scope.kind !== 'project') return null;
  return (
    <>
      <Stack.Screen options={{ title: `${scope.key} settings` }} />
      <AdminGate scope={scope}>
        <Screen>
          <Section title="Access" footer="Applies to every repository in this project.">
            <Row title="Permissions" leading="people" href={settingsHref(scope, 'permissions')} />
            <Row title="Access keys" leading="key" href={settingsHref(scope, 'access-keys')} />
          </Section>
          <Section title="Pull requests and branches" footer="Repositories in this project can inherit these.">
            <Row title="Branching model" leading="branch" href={settingsHref(scope, 'branching-model')} />
            <Row title="Default reviewers" leading="pullRequest" href={settingsHref(scope, 'default-reviewers')} />
          </Section>
        </Screen>
      </AdminGate>
    </>
  );
}
