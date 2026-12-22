import { Stack } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { RepoRef } from '@/lib/links';
import { Button, ChipPicker, PagedList, Pill, Row, space, Text, TextField } from '@/ui';
import { useChange } from '../actions';
import { usePatchList, useRepoRef } from '../api';
import { explainEnvironmentChange } from '../errors';
import { listInterval, usePolling } from '../polling';
import { routes } from '../routes';
import { FormSheet } from '../settings/form-sheet';
import type { Environment, EnvironmentTier } from '../types';
import { environmentsKey, environmentsUrl, useDeployments, useEnvironments } from './api';
import { byTier, currentDeployment, TIERS, tierOf, versionLine } from './model';

export function EnvironmentsScreen() {
  const repo = useRepoRef();
  const environments = useEnvironments(repo);
  const [adding, setAdding] = useState(false);
  const sorted = byTier(environments.items);
  usePolling(false, () => environments.refetch({ cancelRefetch: false }));

  return (
    <>
      <Stack.Screen options={{ title: 'Deployments' }} />
      <PagedList
        result={{ ...environments, items: sorted }}
        keyExtractor={(e) => e.uuid}
        empty={{ title: 'No environments', message: 'Environments track what each pipeline deployed, and where.', icon: 'deploy' }}
        ListHeaderComponent={
          <View style={styles.header}>
            <Button title="New environment" icon="add" onPress={() => setAdding(true)} />
          </View>
        }
        renderItem={(environment) => {
          const i = sorted.indexOf(environment);
          const tier = tierOf(environment);
          return (
            <View>
              {i === 0 || tierOf(sorted[i - 1]) !== tier ? (
                <Text variant="caption" color="textMuted" accessibilityRole="header" style={styles.tier}>
                  {tier}
                </Text>
              ) : null}
              <EnvironmentRow repo={repo} environment={environment} />
            </View>
          );
        }}
      />
      {adding ? <NewEnvironment repo={repo} onClose={() => setAdding(false)} /> : null}
    </>
  );
}

function EnvironmentRow({ repo, environment }: { repo: RepoRef; environment: Environment }) {
  const deployments = useDeployments(repo, environment.uuid);
  usePolling(
    deployments.items.some((d) => d.state?.name === 'IN_PROGRESS') && deployments.error?.kind !== 'rate-limited',
    () => deployments.refetch({ cancelRefetch: false }),
    listInterval(deployments),
  );
  const current = currentDeployment(deployments.items);
  const version = deployments.isPending
    ? 'Loading'
    : deployments.isError
      ? "Couldn't load what's deployed"
      : current
        ? versionLine(current)
        : deployments.items.length
          ? 'No successful deployment lately'
          : 'Nothing deployed yet';
  const deploying = deployments.items.some((d) => d.state?.name === 'IN_PROGRESS');
  return (
    <Row
      leading="deploy"
      title={environment.name}
      subtitle={version}
      trailing={deploying ? <Pill label="Deploying" tone="info" /> : undefined}
      href={routes.environment(repo, environment.uuid)}
      accessibilityLabel={`${environment.name}, ${deploying ? 'deploying, ' : ''}${version}`}
    />
  );
}

function NewEnvironment({ repo, onClose }: { repo: RepoRef; onClose: () => void }) {
  const patch = usePatchList<Environment>(environmentsKey(repo));
  const [name, setName] = useState('');
  const invalid = name && !/^[a-zA-Z0-9 \-_]+$/.test(name) ? 'Use only letters A to Z, digits, spaces, hyphens and underscores.' : undefined;
  const [tier, setTier] = useState<EnvironmentTier>('Test');
  const create = useChange(
    "Couldn't create the environment",
    async (client) => {
      try {
        return await client.post<Environment>(environmentsUrl(repo), {
          type: 'deployment_environment',
          name: name.trim(),
          environment_type: { type: 'deployment_environment_type', name: tier },
        });
      } catch (error) {
        throw explainEnvironmentChange(error);
      }
    },
    (environment) => {
      patch.add(environment);
      onClose();
    },
  );
  return (
    <FormSheet title="New environment" onClose={onClose}>
      <TextField label="Name" value={name} onChangeText={setName} autoCorrect={false} error={invalid} />
      <ChipPicker label="Type" value={tier} onChange={setTier} options={TIERS.map((value) => ({ value, label: value }))} />
      <Button title="Create environment" disabled={!name.trim() || !!invalid} loading={create.isPending} onPress={() => create.mutate(undefined)} />
    </FormSheet>
  );
}

const styles = StyleSheet.create({
  header: { padding: space.lg },
  tier: { paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.xs, textTransform: 'uppercase', fontWeight: '600' },
});
