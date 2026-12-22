import { router, Stack } from 'expo-router';

import { usePagedQuery } from '@/api/hooks';
import { timeAgo } from '@/lib/format';
import { Button, confirm, IconButton, Row, Text } from '@/ui';
import { useAction } from '../api';
import { AdminList, Note } from '../components';
import { sshFingerprint } from '../public-keys';
import { apiPath, scopeKey, scopeName, settingsHref, useScope } from '../scope';
import type { AccessKey } from '../types';

export default function AccessKeys() {
  const scope = useScope();
  const key = ['access-keys', ...scopeKey(scope)];
  const result = usePagedQuery<AccessKey>(key, `${apiPath(scope)}/deploy-keys`, { pagelen: 50 });
  const remove = useAction("Couldn't delete the key", (client, id: number) => client.delete(`${apiPath(scope)}/deploy-keys/${id}`), [key]);
  const ask = async (item: AccessKey) => {
    const name = item.label || item.comment || 'this key';
    const ok = await confirm({
      title: `Delete “${name}”?`,
      message: `Anything using this key, such as a build server, can no longer read ${scopeName(scope)}.\n\n${sshFingerprint(item.key)}`,
      action: 'Delete key',
      destructive: true,
    });
    if (ok) remove.mutate(item.id);
  };
  return (
    <>
      <Stack.Screen options={{ title: 'Access keys' }} />
      <AdminList
        scope={scope}
        result={result}
        keyExtractor={(k) => String(k.id)}
        empty={{ title: 'No access keys', icon: 'key' }}
        header={
          <>
            <Note>SSH keys that can read {scope.kind === 'project' ? 'every repository in this project' : 'this repository'} without a person’s account.</Note>
            <Button title="Add key" icon="add" onPress={() => router.push(settingsHref(scope, 'access-keys/add'))} />
          </>
        }
        renderItem={(item) => {
          const added = item.created_on ?? item.added_on;
          return (
            <Row
              title={item.label || item.comment || 'Unnamed key'}
              subtitle={[added ? `Added ${timeAgo(added)}` : '', item.last_used ? `used ${timeAgo(item.last_used)}` : 'never used'].filter(Boolean).join(' · ')}
              trailing={<IconButton icon="delete" color="danger" label={`Delete ${item.label || item.comment || 'key'}`} onPress={() => void ask(item)} />}>
              <Text variant="mono" color="textMuted" selectable>
                {sshFingerprint(item.key)}
              </Text>
            </Row>
          );
        }}
      />
    </>
  );
}
