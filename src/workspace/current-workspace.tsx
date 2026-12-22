import { Storage } from 'expo-sqlite/kv-store';
import { Stack } from 'expo-router';
import { useSyncExternalStore } from 'react';

import { useApiQuery } from '@/api/hooks';
import type { WorkspaceAccess } from '@/api/models';
import { useSession } from '@/auth/session-provider';

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/**
 * The workspace the tabs are showing. Most of Bitbucket's API is per workspace, so every tab
 * shares this choice; it is remembered per account.
 */
export function useCurrentWorkspace() {
  const key = `workspace.${useSession().id}`;
  const chosen = useSyncExternalStore(subscribe, () => Storage.getItemSync(key));
  const query = useApiQuery(['workspaces'], (client, signal) =>
    client.getAll<WorkspaceAccess>('/user/workspaces', { query: { pagelen: 100, sort: 'slug' }, signal }),
  );
  const workspaces = query.data ?? [];
  const current = workspaces.find((w) => w.workspace.slug === chosen) ?? workspaces[0];
  return {
    /** Slug, or undefined while loading or when the account belongs to no workspace. */
    workspace: current?.workspace.slug,
    isAdmin: current?.administrator ?? false,
    workspaces,
    query,
    select: (slug: string) => {
      Storage.setItemSync(key, slug);
      listeners.forEach((l) => l());
    },
  };
}

/** Header menu for switching workspace. Render it anywhere in a tab's root screen. */
export function WorkspaceMenu() {
  const { workspace, workspaces, select } = useCurrentWorkspace();
  if (workspaces.length < 2) return null;
  return (
    <Stack.Toolbar placement="left">
      <Stack.Toolbar.Menu icon="building.2" title="Workspace" accessibilityLabel={`Workspace: ${workspace}`}>
        {workspaces.map(({ workspace: w }) => (
          <Stack.Toolbar.MenuAction key={w.uuid} isOn={w.slug === workspace} onPress={() => select(w.slug)}>
            {w.slug}
          </Stack.Toolbar.MenuAction>
        ))}
      </Stack.Toolbar.Menu>
    </Stack.Toolbar>
  );
}
