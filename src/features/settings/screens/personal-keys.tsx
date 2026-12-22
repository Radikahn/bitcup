import { router, Stack, useLocalSearchParams, type Href } from 'expo-router';
import { useState } from 'react';

import { path } from '@/api/client';
import { usePagedQuery } from '@/api/hooks';
import { useSession } from '@/auth/session-provider';
import { timeAgo } from '@/lib/format';
import { links } from '@/lib/links';
import { Button, ChipPicker, confirm, IconButton, Row, Text } from '@/ui';
import { useAction } from '../api';
import { AdminList, Note } from '../components';
import type { GpgKey, SshKey } from '../types';

export type KeyKind = 'ssh' | 'gpg';
export const personalKeyHref = (page: string, params = '') => `${links.accountKeys() as string}/${page}${params}` as Href;
export const keysPath = (user: string, kind: KeyKind) => path`/users/${user}/${`${kind}-keys`}`;

const usage = (added?: string, lastUsed?: string | null, expires?: string | null) =>
  [added ? `Added ${timeAgo(added)}` : '', lastUsed ? `used ${timeAgo(lastUsed)}` : 'never used', expires ? `expires ${timeAgo(expires)}` : ''].filter(Boolean).join(' · ');

export default function PersonalKeys() {
  const params = useLocalSearchParams<{ kind?: KeyKind }>();
  const [kind, setKind] = useState<KeyKind>(params.kind ?? 'ssh');
  const header = (
    <>
      <ChipPicker<KeyKind> label="Key type" value={kind} onChange={setKind} options={[{ value: 'ssh', label: 'SSH' }, { value: 'gpg', label: 'GPG' }]} />
      <Note>{kind === 'ssh' ? 'SSH keys let your computers clone, pull and push as you.' : 'GPG keys let Bitbucket verify the commits you sign.'}</Note>
      <Button title={kind === 'ssh' ? 'Add SSH key' : 'Add GPG key'} icon="add" onPress={() => router.push(personalKeyHref('add', `?kind=${kind}`))} />
    </>
  );
  return (
    <>
      <Stack.Screen options={{ title: 'SSH and GPG keys' }} />
      {kind === 'ssh' ? <SshKeys header={header} /> : <GpgKeys header={header} />}
    </>
  );
}

function SshKeys({ header }: { header: React.ReactNode }) {
  const user = useSession().user.uuid;
  const result = usePagedQuery<SshKey>(['ssh-keys'], keysPath(user, 'ssh'), { pagelen: 50 });
  return (
    <AdminList
      result={result}
      header={header}
      keyExtractor={(k) => k.uuid}
      empty={{ title: 'No SSH keys', icon: 'key' }}
      renderItem={(key) => (
        <Row
          title={key.label || key.comment || 'Unnamed key'}
          subtitle={usage(key.created_on, key.last_used, key.expires_on)}
          href={personalKeyHref(`ssh/${encodeURIComponent(key.uuid)}`)}>
          <Text variant="mono" color="textMuted">
            {key.fingerprint ? `SHA256:${key.fingerprint.replace(/^SHA256:/, '')}` : ''}
          </Text>
        </Row>
      )}
    />
  );
}

function GpgKeys({ header }: { header: React.ReactNode }) {
  const user = useSession().user.uuid;
  const result = usePagedQuery<GpgKey>(['gpg-keys'], keysPath(user, 'gpg'), { pagelen: 50 });
  const remove = useAction("Couldn't delete the key", (client, fingerprint: string) => client.delete(`${keysPath(user, 'gpg')}${path`/${fingerprint}`}`), [['gpg-keys']]);
  const ask = async (key: GpgKey) => {
    const ok = await confirm({
      title: `Delete “${key.name || key.key_id}”?`,
      message: `Bitbucket will stop verifying commits signed with it.\n\n${key.fingerprint}`,
      action: 'Delete key',
      destructive: true,
    });
    if (ok) remove.mutate(key.fingerprint);
  };
  return (
    <AdminList
      result={result}
      header={header}
      keyExtractor={(k) => k.fingerprint}
      empty={{ title: 'No GPG keys', icon: 'key' }}
      renderItem={(key) => (
        <Row
          title={key.name || key.key_id || 'Unnamed key'}
          subtitle={usage(key.added_on ?? key.created_on, key.last_used, key.expires_on)}
          trailing={<IconButton icon="delete" color="danger" label={`Delete ${key.name || key.key_id}`} onPress={() => void ask(key)} />}>
          <Text variant="mono" color="textMuted" selectable>
            {key.fingerprint.toUpperCase().replace(/(.{4})/g, '$1 ').trim()}
          </Text>
        </Row>
      )}
    />
  );
}
