import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { useApiQuery } from '@/api/hooks';
import { shortHash } from '@/lib/format';
import { links, type RepoRef } from '@/lib/links';
import { Button, confirm, PagedList, Row, Section, space, Text } from '@/ui';
import { useChange } from '../actions';
import { repoKey, usePatchList, useRepoRef } from '../api';
import { explainEnvironmentChange } from '../errors';
import { usePolling } from '../polling';
import { routes } from '../routes';
import { describeStatus } from '../status';
import { StatusMark } from '../status-pill';
import { environmentVariables, VariableList } from '../settings/variables';
import type { Deployment, Environment } from '../types';
import { environmentsKey, environmentsUrl, useDeployments } from './api';
import { commitOf, currentDeployment, deploymentState, pipelineOf, tierOf, versionLine } from './model';

function useEnvironment(repo: RepoRef, uuid: string) {
  return useApiQuery([...repoKey('environment', repo), uuid], (client, signal) =>
    client.get<Environment>(`${environmentsUrl(repo)}${path`/${uuid}`}`, { signal }),
  );
}

export function EnvironmentScreen() {
  const repo = useRepoRef();
  const { environment: uuid } = useLocalSearchParams<{ environment: string }>();
  const environment = useEnvironment(repo, uuid);
  const deployments = useDeployments(repo, uuid);
  usePolling(deployments.items.some((d) => d.state?.name === 'IN_PROGRESS'), () => deployments.refetch({ cancelRefetch: false }));
  const patch = usePatchList<Environment>(environmentsKey(repo));

  const remove = useChange(
    "Couldn't delete the environment",
    async (client) => {
      try {
        await client.delete(`${environmentsUrl(repo)}${path`/${uuid}`}`);
      } catch (error) {
        throw explainEnvironmentChange(error);
      }
    },
    () => {
      patch.remove(uuid);
      router.back();
    },
  );

  const name = environment.data?.name ?? 'Environment';
  const onDelete = async () => {
    const ok = await confirm({
      title: `Delete ${name}?`,
      message: "Its variables and deployment history go with it. This can't be undone.",
      action: 'Delete',
      destructive: true,
    });
    if (ok) remove.mutate(undefined);
  };

  const current = currentDeployment(deployments.items);
  const locked = environment.data?.lock?.name && environment.data.lock.name !== 'OPEN';

  return (
    <>
      <Stack.Screen options={{ title: name }} />
      <PagedList
        result={deployments}
        keyExtractor={(d) => d.uuid}
        empty={{ title: 'Nothing deployed yet', message: `Steps with "deployment: ${environment.data?.slug ?? name}" appear here.`, icon: 'deploy' }}
        ListHeaderComponent={
          <View style={styles.header}>
            {environment.data ? (
              <Text color="textMuted">
                {[`${tierOf(environment.data)} environment`, locked ? 'Locked' : null, environment.data.restrictions?.admin_only ? 'Admins only' : null]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            ) : null}
            {current ? (
              <View accessible style={styles.current}>
                <Text variant="caption" color="textMuted">
                  Current version
                </Text>
                <Text variant="heading">{versionLine(current)}</Text>
              </View>
            ) : null}
            <Section>
              <Row
                leading="key"
                title="Variables"
                href={routes.environmentVariables(repo, uuid)}
              />
            </Section>
            <Text variant="heading" accessibilityRole="header">
              History
            </Text>
          </View>
        }
        ListFooterComponent={
          <View style={styles.header}>
            {deployments.hasNextPage ? (
              <Button kind="plain" title="Load older deployments" loading={deployments.isFetchingNextPage} onPress={() => void deployments.fetchNextPage()} />
            ) : null}
            <Button kind="danger" title="Delete environment" icon="delete" loading={remove.isPending} onPress={() => void onDelete()} />
          </View>
        }
        renderItem={(d) => <DeploymentRow repo={repo} deployment={d} />}
      />
    </>
  );
}

function DeploymentRow({ repo, deployment }: { repo: RepoRef; deployment: Deployment }) {
  const state = deploymentState(deployment);
  const status = describeStatus(state).label;
  const commit = commitOf(deployment);
  const pipeline = pipelineOf(deployment);
  return (
    <View>
      <Row
        leading={<StatusMark state={state} />}
        title={versionLine(deployment) || 'Deployment'}
        subtitle={status}
        href={pipeline ? links.pipeline(repo, pipeline) : undefined}
        accessibilityLabel={`${status}, ${versionLine(deployment)}${pipeline ? ', opens the pipeline' : ''}`}
      />
      {commit ? (
        <View style={styles.commit}>
          <Button kind="plain" icon="commit" title={`Commit ${shortHash(commit)}`} onPress={() => router.push(links.commit(repo, commit))} />
        </View>
      ) : null}
    </View>
  );
}

export function EnvironmentVariablesScreen() {
  const repo = useRepoRef();
  const { environment: uuid } = useLocalSearchParams<{ environment: string }>();
  const environment = useEnvironment(repo, uuid);
  return (
    <>
      <Stack.Screen options={{ title: environment.data ? `${environment.data.name} variables` : 'Variables' }} />
      <VariableList scope={environmentVariables(repo, uuid)} />
    </>
  );
}

const styles = StyleSheet.create({
  header: { padding: space.lg, gap: space.md },
  current: { gap: space.xs },
  commit: { alignItems: 'flex-start', paddingLeft: space.xl },
});
