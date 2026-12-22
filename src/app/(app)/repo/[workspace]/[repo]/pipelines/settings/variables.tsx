import { Stack } from 'expo-router';

import { useRepoRef } from '@/features/pipelines/api';
import { repositoryVariables, VariableList } from '@/features/pipelines/settings/variables';

export default function RepositoryVariables() {
  const repo = useRepoRef();
  return (
    <>
      <Stack.Screen options={{ title: 'Repository variables' }} />
      <VariableList scope={repositoryVariables(repo)} />
    </>
  );
}
