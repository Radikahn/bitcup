import * as Clipboard from 'expo-clipboard';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';

import { path } from '@/api/client';
import { ApiError } from '@/api/errors';
import { useApiQuery, usePagedQuery } from '@/api/hooks';
import { Button, confirm, hapticSuccess, InlineError, Loading, Row, Screen, Section, showError, space, Text, TextField } from '@/ui';
import { ActionRow } from '../action-row';
import { useChange } from '../actions';
import { repoKey, repoPath, usePatchList, useRepoRef } from '../api';
import { explainLoad } from '../errors';
import type { KnownHost } from '../types';
import { FormSheet } from './form-sheet';

export function SshScreen() {
  const repo = useRepoRef();
  const base = `${repoPath(repo)}/pipelines_config/ssh`;
  const keyKey = repoKey('ssh-key', repo);
  const hostsKey = repoKey('known-hosts', repo);
  const queryClient = useQueryClient();
  const patch = usePatchList<KnownHost>(hostsKey);

  const keyPair = useApiQuery(keyKey, async (client, signal) => {
    try {
      return await client.get<{ public_key: string }>(`${base}/key_pair`, { signal });
    } catch (error) {
      if (error instanceof ApiError && error.kind === 'not-found') return null;
      throw error;
    }
  });
  const hosts = usePagedQuery<KnownHost>(hostsKey, `${base}/known_hosts`, { pagelen: 100 });
  const [editing, setEditing] = useState<'key' | 'host' | null>(null);

  const removeKey = useChange(
    "Couldn't delete the key",
    (client) => client.delete(`${base}/key_pair`),
    () => queryClient.setQueryData(keyKey, null),
  );
  const removeHost = useChange(
    "Couldn't delete the host",
    (client, uuid: string) => client.delete(`${base}/known_hosts${path`/${uuid}`}`),
    (_, uuid) => patch.remove(uuid),
  );

  const onDeleteKey = async () => {
    const ok = await confirm({
      title: 'Delete the SSH key?',
      message: 'Servers and repositories that trust it will refuse your builds. The private key cannot be recovered.',
      action: 'Delete',
      destructive: true,
    });
    if (ok) removeKey.mutate(undefined);
  };
  const onDeleteHost = async (host: KnownHost) => {
    const ok = await confirm({ title: `Remove ${host.hostname}?`, message: 'Builds will no longer trust it.', action: 'Remove', destructive: true });
    if (ok) removeHost.mutate(host.uuid);
  };
  const copy = async (value: string) => {
    try {
      await Clipboard.setStringAsync(value);
      hapticSuccess();
    } catch (error) {
      showError("Couldn't copy", error);
    }
  };

  return (
    <Screen onRefresh={() => Promise.all([keyPair.refetch(), hosts.refetch()])}>
      <Stack.Screen options={{ title: 'SSH keys' }} />
      <View style={styles.group}>
        <Text variant="heading" accessibilityRole="header">
          Key pair
        </Text>
        <Text variant="caption" color="textMuted">
          Builds use this key to reach other servers. The private key is write-only: nobody can read it back.
        </Text>
        {keyPair.error ? (
          <InlineError error={explainLoad(keyPair.error, 'repository')} onRetry={() => void keyPair.refetch()} />
        ) : keyPair.data === undefined ? (
          <Loading />
        ) : keyPair.data ? (
          <>
            <Text variant="mono" selectable numberOfLines={6}>
              {keyPair.data.public_key}
            </Text>
            <Button kind="secondary" icon="copy" title="Copy public key" onPress={() => void copy(keyPair.data!.public_key)} />
            <Button kind="secondary" icon="edit" title="Replace key pair" onPress={() => setEditing('key')} />
            <Button kind="danger" icon="delete" title="Delete key pair" loading={removeKey.isPending} onPress={() => void onDeleteKey()} />
          </>
        ) : (
          <Button title="Add key pair" icon="add" onPress={() => setEditing('key')} />
        )}
      </View>

      <Section title="Known hosts" footer="Servers your builds are allowed to connect to over SSH.">
        {hosts.items.map((host) => (
          <ActionRow
            key={host.uuid}
            title={host.hostname}
            // A node isn't cut off after two lines, and a fingerprint is only any use whole.
            subtitle={
              <Text variant="caption" color="textMuted">
                {`${host.public_key.key_type} ${host.public_key.sha256_fingerprint ?? host.public_key.md5_fingerprint ?? ''}`}
              </Text>
            }
            label={`Remove ${host.hostname}`}
            onPress={() => void onDeleteHost(host)}
          />
        ))}
        {hosts.isPending ? <Loading /> : null}
        {hosts.error ? <InlineError error={explainLoad(hosts.error, 'repository')} onRetry={() => void hosts.refetch()} /> : null}
        {hosts.hasNextPage ? <Button kind="plain" title="Load more" onPress={() => void hosts.fetchNextPage()} /> : null}
        <Row title="Add host" leading="add" onPress={() => setEditing('host')} />
      </Section>

      {editing === 'key' ? <KeyForm url={`${base}/key_pair`} replacing={!!keyPair.data} onClose={() => setEditing(null)} onSaved={(data) => queryClient.setQueryData(keyKey, data)} /> : null}
      {editing === 'host' ? <HostForm url={`${base}/known_hosts`} onClose={() => setEditing(null)} onSaved={patch.add} /> : null}
    </Screen>
  );
}

function KeyForm({ url, replacing, onClose, onSaved }: { url: string; replacing: boolean; onClose: () => void; onSaved: (data: { public_key: string }) => void }) {
  const [publicKey, setPublicKey] = useState('');
  const [privateKey, setPrivateKey] = useState('');
  const save = useChange(
    "Couldn't save the key",
    (client) => client.put<{ public_key: string }>(url, { public_key: publicKey.trim(), private_key: `${privateKey.trim()}\n` }),
    (saved) => {
      onSaved({ public_key: saved.public_key });
      onClose();
    },
  );
  const onSave = async () => {
    const ok =
      !replacing ||
      (await confirm({
        title: 'Replace the SSH key?',
        message: 'Servers and repositories that trust the current key will refuse your builds until they trust the new one. The current private key cannot be recovered.',
        action: 'Replace',
        destructive: true,
      }));
    if (ok) save.mutate(undefined);
  };
  return (
    <FormSheet title="SSH key pair" onClose={onClose}>
      <TextField label="Public key" value={publicKey} onChangeText={setPublicKey} multiline autoCapitalize="none" autoCorrect={false} />
      <TextField
        label="Private key"
        value={privateKey}
        onChangeText={setPrivateKey}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        hint="Saved write-only. Use a key made for this purpose, without a passphrase."
      />
      <Button title="Save" disabled={!publicKey.trim() || !privateKey.trim()} loading={save.isPending} onPress={() => void onSave()} />
    </FormSheet>
  );
}

function HostForm({ url, onClose, onSaved }: { url: string; onClose: () => void; onSaved: (host: KnownHost) => void }) {
  const [hostname, setHostname] = useState('');
  const [line, setLine] = useState('');
  // Accepts what `ssh-keyscan` prints as well as a bare "type key". Key data always starts with AAAA.
  const match = /(?:^|\s)(ssh-\S+|ecdsa-\S+)\s+(AAAA[A-Za-z0-9+/=]+)/.exec(line);
  const save = useChange(
    "Couldn't add the host",
    // The parts are passed in: under the React Compiler, `match![1]` in here is read while rendering.
    (client, [, keyType, key]: RegExpExecArray) => client.post<KnownHost>(url, { hostname: hostname.trim(), public_key: { key_type: keyType, key } }),
    (host) => {
      onSaved(host);
      onClose();
    },
  );
  return (
    <FormSheet title="New known host" onClose={onClose}>
      <TextField label="Host name" value={hostname} onChangeText={setHostname} autoCapitalize="none" autoCorrect={false} keyboardType="url" />
      <TextField
        label="Host public key"
        value={line}
        onChangeText={setLine}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        hint="Paste the line ssh-keyscan prints for the host."
        error={line && !match ? 'That doesn’t look like an SSH public key.' : undefined}
      />
      <Button title="Add host" disabled={!hostname.trim() || !match} loading={save.isPending} onPress={() => save.mutate(match!)} />
    </FormSheet>
  );
}

const styles = StyleSheet.create({ group: { gap: space.sm } });
