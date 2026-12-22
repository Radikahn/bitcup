import { router, Stack } from 'expo-router';

import { AddKeyForm } from '../add-key-form';
import { useAction } from '../api';
import { apiPath, scopeKey, scopeName, useScope } from '../scope';

export default function AddAccessKey() {
  const scope = useScope();
  const add = useAction("Couldn't add the key", (client, body: { label: string; key: string }) => client.post(`${apiPath(scope)}/deploy-keys`, body), [
    ['access-keys', ...scopeKey(scope)],
  ]);
  return (
    <>
      <Stack.Screen options={{ title: 'Add access key' }} />
      <AddKeyForm
        kind="ssh"
        note="Paste the public half of a key made for this purpose. A key can’t also be someone’s personal SSH key."
        consequence={`Whoever holds the private half can read ${scope.kind === 'project' ? `every repository in ${scopeName(scope)}` : scopeName(scope)}.`}
        loading={add.isPending}
        onAdd={(body) => add.mutate(body, { onSuccess: () => router.back() })}
      />
    </>
  );
}
