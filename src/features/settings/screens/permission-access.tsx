import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { path } from '@/api/client';
import { ApiError } from '@/api/errors';
import { useApiQuery } from '@/api/hooks';
import type { Account } from '@/api/models';
import { useSession } from '@/auth/session-provider';
import { Button, ChipPicker, confirm, QueryScreen, Row, Section, Text } from '@/ui';
import { useAction } from '../api';
import { Note } from '../components';
import { isLower, LEVELS, levelLabel, SELF_WARNING } from '../permissions';
import { apiPath, scopeKey, scopeName, useScope, type Scope } from '../scope';
import type { Permission, PermissionEntry } from '../types';

export default function PermissionAccess() {
  const scope = useScope();
  const params = useLocalSearchParams<{ type: string; id: string }>();
  const id = params.id;
  // From the route, which a link can set, and part of the request path below.
  const type = params.type === 'groups' ? 'groups' : 'users';
  const url = `${apiPath(scope)}/permissions-config/${type}${path`/${id}`}`;
  const query = useApiQuery(['permissions', ...scopeKey(scope), type, id], async (client, signal): Promise<PermissionEntry> => {
    try {
      return await client.get<PermissionEntry>(url, { signal });
    } catch (error) {
      if (!(error instanceof ApiError && error.kind === 'not-found')) throw error;
      // Not granted yet. Look the person up, so the confirmation can say who gets access.
      if (type === 'groups') return { permission: 'none', group: { slug: id } };
      return { permission: 'none', user: await client.get<Account>(path`/users/${id}`, { signal }) };
    }
  });
  return (
    <>
      <Stack.Screen options={{ title: 'Access' }} />
      <QueryScreen query={query}>{(entry) => <Form scope={scope} url={url} entry={entry} />}</QueryScreen>
    </>
  );
}

function Form({ scope, url, entry }: { scope: Scope; url: string; entry: PermissionEntry }) {
  const me = useSession().user.uuid;
  const isMe = entry.user?.uuid === me;
  const name = entry.user?.display_name ?? entry.group?.name ?? entry.group?.slug ?? 'this person';
  const current = entry.permission;
  const [level, setLevel] = useState<Permission>(current === 'none' ? 'read' : current);
  const levels = (Object.keys(LEVELS) as (keyof typeof LEVELS)[]).filter((l) => l !== 'create-repo' || scope.kind === 'project');

  const keys = [['permissions', ...scopeKey(scope)], ['settings-access', ...scopeKey(scope)]];
  const save = useAction("Couldn't change access", (client, permission: Permission) => client.put(url, { permission }), keys);
  const remove = useAction("Couldn't remove access", (client) => client.delete(url), keys);

  const groupWarning = entry.group ? ' Anyone who relies on this group, possibly you, is affected.' : '';
  const submit = async () => {
    const lowering = isLower(level, current);
    const ok = await confirm({
      title: current === 'none' ? `Give ${name} ${levelLabel(level)} access?` : `Change ${name} to ${levelLabel(level)}?`,
      message: `${scopeName(scope)}: ${LEVELS[level as keyof typeof LEVELS].allows}${lowering ? (isMe ? `\n\n${SELF_WARNING}` : groupWarning) : ''}`,
      action: current === 'none' ? 'Give access' : 'Change access',
      destructive: lowering,
    });
    if (ok) save.mutate(level, { onSuccess: () => router.back() });
  };
  const removeAccess = async () => {
    const ok = await confirm({
      title: `Remove ${name}?`,
      message: `Removes the ${levelLabel(current)} access given directly on ${scopeName(scope)}. Access from groups, the project or the workspace stays.${isMe ? `\n\n${SELF_WARNING}` : groupWarning}`,
      action: 'Remove access',
      destructive: true,
    });
    if (ok) remove.mutate(undefined, { onSuccess: () => router.back() });
  };

  return (
    <>
      <Section>
        <Row title={name} subtitle={current === 'none' ? 'No access given directly' : `${levelLabel(current)} access, given directly`} leading={entry.user ? 'account' : 'people'} />
      </Section>
      <ChipPicker<Permission> label="Access level" value={level} onChange={setLevel} options={levels.map((l) => ({ value: l, label: LEVELS[l].label }))} />
      <Text color="textMuted">{LEVELS[level as keyof typeof LEVELS].allows}</Text>
      {isMe && isLower(level, current) ? <Note tone="danger">{SELF_WARNING}</Note> : null}
      <Button title={current === 'none' ? 'Give access' : 'Save'} disabled={level === current} loading={save.isPending} onPress={() => void submit()} />
      {current !== 'none' ? <Button kind="danger" title="Remove access" icon="delete" loading={remove.isPending} onPress={() => void removeAccess()} /> : null}
    </>
  );
}
