import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { path } from '@/api/client';
import { usePagedQuery } from '@/api/hooks';
import type { Account } from '@/api/models';
import { useSession } from '@/auth/session-provider';
import { Avatar, Button, ChipPicker, Pill, Row } from '@/ui';
import { AdminList, Note } from '../components';
import { levelLabel } from '../permissions';
import { apiPath, scopeKey, settingsHref, useScope, type Scope } from '../scope';
import type { Permission, PermissionEntry } from '../types';

type Tab = 'users' | 'groups' | 'effective';

export default function Permissions() {
  const scope = useScope();
  const [tab, setTab] = useState<Tab>('users');
  const header = (
    <>
      <ChipPicker<Tab>
        label="Show"
        value={tab}
        onChange={setTab}
        options={[
          { value: 'users', label: 'People' },
          { value: 'groups', label: 'Groups' },
          ...(scope.kind === 'repo' ? [{ value: 'effective' as const, label: 'Who has access' }] : []),
        ]}
      />
      <Note>
        {tab === 'effective'
          ? 'Everyone who can open this repository, and their highest access from any source.'
          : scope.kind === 'project'
            ? 'Access given directly on this project. It applies to all of its repositories.'
            : 'Access given directly on this repository. Project and workspace access is added on top.'}
      </Note>
      {tab !== 'effective' ? <Button title={tab === 'users' ? 'Add person' : 'Add group'} icon="add" onPress={() => router.push(settingsHref(scope, 'permissions/add', { type: tab }))} /> : null}
    </>
  );
  return (
    <>
      <Stack.Screen options={{ title: 'Permissions' }} />
      {tab === 'effective' && scope.kind === 'repo' ? <Effective scope={scope} header={header} /> : <Explicit scope={scope} type={tab === 'groups' ? 'groups' : 'users'} header={header} />}
    </>
  );
}

// The View keeps the pill centred in the row.
const Level = ({ permission }: { permission: Permission }) => (
  <View>
    <Pill label={levelLabel(permission)} />
  </View>
);

function Explicit({ scope, type, header }: { scope: Scope; type: 'users' | 'groups'; header: React.ReactNode }) {
  const me = useSession().user.uuid;
  const result = usePagedQuery<PermissionEntry>(['permissions', ...scopeKey(scope), type], `${apiPath(scope)}/permissions-config/${type}`, { pagelen: 50 });
  // Removed people can linger in the list with "none".
  const items = result.items.filter((entry) => entry.permission !== 'none');
  return (
    <AdminList
      scope={scope}
      result={{ ...result, items }}
      header={header}
      keyExtractor={(e) => e.user?.uuid ?? e.group!.slug}
      empty={{ title: type === 'users' ? 'No one added directly' : 'No groups added', icon: 'people' }}
      renderItem={(entry) => {
        const name = entry.user?.display_name ?? entry.group!.name ?? entry.group!.slug;
        return (
          <Row
            title={name}
            subtitle={entry.user?.uuid === me ? 'You' : ''}
            leading={entry.user ? <Avatar account={entry.user} /> : 'people'}
            trailing={<Level permission={entry.permission} />}
            accessibilityLabel={`${name}, ${levelLabel(entry.permission)} access`}
            href={settingsHref(scope, 'permissions/access', { type, id: entry.user?.uuid ?? entry.group!.slug })}
          />
        );
      }}
    />
  );
}

function Effective({ scope, header }: { scope: Extract<Scope, { kind: 'repo' }>; header: React.ReactNode }) {
  const me = useSession().user.uuid;
  const result = usePagedQuery<PermissionEntry & { user: Account }>(
    ['permissions', ...scopeKey(scope), 'effective'],
    path`/workspaces/${scope.workspace}/permissions/repositories/${scope.repo}`,
    { pagelen: 50 },
  );
  const direct = usePagedQuery<PermissionEntry>(['permissions', ...scopeKey(scope), 'users'], `${apiPath(scope)}/permissions-config/users`, { pagelen: 50 });
  const source = (entry: PermissionEntry & { user: Account }) => {
    const own = direct.items.find((d) => d.user?.uuid === entry.user.uuid && d.permission !== 'none');
    if (own?.permission === entry.permission) return 'Added directly';
    // With more direct entries still to load, absence proves nothing.
    if (!own && (direct.hasNextPage || !direct.isSuccess)) return '';
    return own ? `Added with ${levelLabel(own.permission)}, more through a group, the project or the workspace` : 'Through a group, the project or the workspace';
  };
  return (
    <AdminList
      scope={scope}
      result={result}
      header={header}
      keyExtractor={(e) => e.user.uuid}
      empty={{ title: 'No one has access', icon: 'people' }}
      renderItem={(entry) => (
        <Row
          title={entry.user.uuid === me ? `${entry.user.display_name} (you)` : entry.user.display_name}
          subtitle={source(entry)}
          leading={<Avatar account={entry.user} />}
          trailing={<Level permission={entry.permission} />}
        />
      )}
    />
  );
}
