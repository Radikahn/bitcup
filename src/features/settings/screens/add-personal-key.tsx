import { router, Stack, useLocalSearchParams } from 'expo-router';

import { useSession } from '@/auth/session-provider';
import { AddKeyForm } from '../add-key-form';
import { useAction } from '../api';
import { keysPath, type KeyKind } from './personal-keys';

export default function AddPersonalKey() {
  const { kind = 'ssh' } = useLocalSearchParams<{ kind?: KeyKind }>();
  const user = useSession().user.uuid;
  const add = useAction(
    "Couldn't add the key",
    // GPG keys are named with `name`, SSH keys with `label`.
    (client, { label, key }: { label: string; key: string }) => client.post(keysPath(user, kind), kind === 'ssh' ? { label, key } : { name: label, key }),
    [[`${kind}-keys`]],
  );
  return (
    <>
      <Stack.Screen options={{ title: kind === 'ssh' ? 'Add SSH key' : 'Add GPG key' }} />
      <AddKeyForm
        kind={kind}
        note={
          kind === 'ssh'
            ? 'Paste your public key, usually from a file such as ~/.ssh/id_ed25519.pub.'
            : 'Paste the output of gpg --armor --export for your key. One of its email addresses must be on your account.'
        }
        consequence={kind === 'ssh' ? 'Whoever holds the private half can read and change code as you.' : 'Commits signed with it will show as verified for you.'}
        loading={add.isPending}
        onAdd={(values) => add.mutate(values, { onSuccess: () => router.back() })}
      />
    </>
  );
}
