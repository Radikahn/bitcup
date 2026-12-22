import type { ReactNode } from 'react';

import { ApiError } from '@/api/errors';
import { useApiQuery } from '@/api/hooks';
import { EmptyState, ErrorState, Loading, Screen } from '@/ui';
import { apiPath, scopeKey, scopeName, type Scope } from './scope';

/** A 403 caused by the person's role, not by what their token is allowed to do. */
export const isRoleDenied = (error: unknown) => error instanceof ApiError && error.kind === 'forbidden' && !error.requiredScopes.length;

export function NeedsAdmin({ scope }: { scope: Scope }) {
  return (
    <EmptyState
      icon="lock"
      title="Admin access needed"
      message={`You can't change the settings of ${scopeName(scope)}. Ask one of its admins to make the change, or to give you admin access.`}
    />
  );
}

/**
 * Shows a repository's or project's settings menu only to admins. There's no endpoint that
 * answers "am I an admin here?", so this reads something only admins may.
 */
export function AdminGate({ scope, children }: { scope: Exclude<Scope, { kind: 'workspace' }>; children: ReactNode }) {
  const probe = scope.kind === 'repo' ? '/override-settings' : '/branching-model/settings';
  const query = useApiQuery(['settings-access', ...scopeKey(scope)], (client, signal) => client.get<object>(apiPath(scope) + probe, { signal }));
  if (query.isSuccess) return children;
  return (
    <Screen>
      {isRoleDenied(query.error) ? <NeedsAdmin scope={scope} /> : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : <Loading />}
    </Screen>
  );
}
