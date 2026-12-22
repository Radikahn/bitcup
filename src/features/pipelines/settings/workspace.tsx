/** Pipeline settings shared by a whole workspace. Administration links here. */
import { Stack, useLocalSearchParams } from 'expo-router';

import { Row, Screen, Section } from '@/ui';
import { routes } from '../routes';
import { RunnerList, workspaceRunners } from './runners';
import { VariableList, workspaceVariables } from './variables';

const useWorkspaceParam = () => useLocalSearchParams<{ workspace: string }>().workspace;

export function WorkspacePipelineSettingsScreen() {
  const workspace = useWorkspaceParam();
  return (
    <Screen>
      <Stack.Screen options={{ title: 'Pipeline settings' }} />
      <Section footer={`Shared by every repository in ${workspace}.`}>
        <Row leading="key" title="Workspace variables" href={routes.workspaceVariables(workspace)} />
        <Row leading="pipeline" title="Workspace runners" href={routes.workspaceRunners(workspace)} />
      </Section>
    </Screen>
  );
}

export function WorkspaceVariablesScreen() {
  return (
    <>
      <Stack.Screen options={{ title: 'Workspace variables' }} />
      <VariableList scope={workspaceVariables(useWorkspaceParam())} />
    </>
  );
}

export function WorkspaceRunnersScreen() {
  return (
    <>
      <Stack.Screen options={{ title: 'Workspace runners' }} />
      <RunnerList scope={workspaceRunners(useWorkspaceParam())} />
    </>
  );
}
