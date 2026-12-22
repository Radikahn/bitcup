import { useMutation, useQueryClient } from '@tanstack/react-query';
import { StyleSheet, View } from 'react-native';

import { useClient } from '@/auth/session-provider';
import type { RepoRef } from '@/lib/links';
import { Button, hapticSuccess, radius, showError, space, Text, useColors } from '@/ui';
import { repoKey, repoPath, type PipelinesSetup } from './api';
import { explain } from './errors';

export function useSetPipelinesEnabled(repo: RepoRef) {
  const client = useClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) => client.put(`${repoPath(repo)}/pipelines_config`, { enabled }),
    onSuccess: (_, enabled) => {
      queryClient.setQueryData<PipelinesSetup>(repoKey('pipelines-config', repo), enabled ? 'enabled' : 'disabled');
      hapticSuccess();
    },
    onError: (error, enabled) => showError(enabled ? "Couldn't turn on Pipelines" : "Couldn't turn off Pipelines", explain(error)),
  });
}

/** Why nothing will run here, with the button that fixes it. Renders nothing once Pipelines is on. */
export function SetupNotice({ repo, setup }: { repo: RepoRef; setup: PipelinesSetup | undefined }) {
  const colors = useColors();
  const enable = useSetPipelinesEnabled(repo);
  if (!setup || setup === 'enabled') return null;
  const never = setup === 'never-configured';
  return (
    <View style={[styles.notice, { backgroundColor: colors.warningSoft }]}>
      <Text variant="heading">{never ? "Pipelines isn't set up" : 'Pipelines is turned off'}</Text>
      <Text variant="caption">
        {never
          ? 'Turn Pipelines on, then add a bitbucket-pipelines.yml file that says what to run.'
          : 'Nothing runs while Pipelines is off. Past runs are kept.'}
      </Text>
      <Button title="Turn on Pipelines" loading={enable.isPending} onPress={() => enable.mutate(true)} />
    </View>
  );
}

const styles = StyleSheet.create({ notice: { borderRadius: radius.lg, padding: space.lg, gap: space.sm } });
