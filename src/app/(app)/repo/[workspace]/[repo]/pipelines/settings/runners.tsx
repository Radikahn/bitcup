import { Stack } from 'expo-router';

import { useRepoRef } from '@/features/pipelines/api';
import { repositoryRunners, RunnerList } from '@/features/pipelines/settings/runners';

export default function RepositoryRunners() {
  const repo = useRepoRef();
  return (
    <>
      <Stack.Screen options={{ title: 'Runners' }} />
      <RunnerList scope={repositoryRunners(repo)} />
    </>
  );
}
