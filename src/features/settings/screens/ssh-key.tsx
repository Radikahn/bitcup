import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { path } from '@/api/client';
import { useApiQuery } from '@/api/hooks';
import { useSession } from '@/auth/session-provider';
import { Button, confirm, QueryScreen, Text, TextField } from '@/ui';
import { useAction } from '../api';
import type { SshKey } from '../types';
import { keysPath } from './personal-keys';

export default function SshKeyScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useSession().user.uuid;
  const url = `${keysPath(user, 'ssh')}${path`/${id}`}`;
  const query = useApiQuery(['ssh-keys', id], (client, signal) => client.get<SshKey>(url, { signal }));
  return (
    <>
      <Stack.Screen options={{ title: 'SSH key' }} />
      <QueryScreen query={query}>{(key) => <Form url={url} item={key} />}</QueryScreen>
    </>
  );
}

function Form({ url, item }: { url: string; item: SshKey }) {
  const [label, setLabel] = useState(item.label ?? '');
  const rename = useAction("Couldn't rename the key", (client) => client.put(url, { label: label.trim() }), [['ssh-keys']]);
  const remove = useAction("Couldn't delete the key", (client) => client.delete(url), [['ssh-keys']]);
  const fingerprint = item.fingerprint ? `SHA256:${item.fingerprint.replace(/^SHA256:/, '')}` : '';
  const destroy = async () => {
    const ok = await confirm({
      title: `Delete “${item.label || item.comment || 'this key'}”?`,
      message: `Computers using this key can no longer clone, pull or push as you. Bitbucket may not accept the same key again for 30 days.\n\n${fingerprint}`,
      action: 'Delete key',
      destructive: true,
    });
    if (ok) remove.mutate(undefined, { onSuccess: () => router.back() });
  };
  return (
    <>
      <TextField label="Name" value={label} onChangeText={setLabel} />
      <Button title="Rename" disabled={!label.trim() || label.trim() === item.label} loading={rename.isPending} onPress={() => rename.mutate(undefined, { onSuccess: () => router.back() })} />
      <Text variant="mono" selectable>
        {fingerprint}
      </Text>
      <Text variant="mono" color="textMuted" selectable>
        {item.key}
      </Text>
      <Button kind="danger" title="Delete key" icon="delete" loading={remove.isPending} onPress={() => void destroy()} />
    </>
  );
}
