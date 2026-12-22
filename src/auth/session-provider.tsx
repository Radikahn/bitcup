import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createContext, use, useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';

import { BitbucketClient } from '@/api/client';
import { ApiError } from '@/api/errors';
import { demoTransport } from '@/mocks/demo';
import { credentialsFor } from './credentials';
import type { Session } from './session';
import { sessionStore } from './session-store';

const ClientContext = createContext<BitbucketClient | null>(null);
const SessionContext = createContext<Session | null>(null);

export function useSessionState() {
  return useSyncExternalStore(sessionStore.subscribe, sessionStore.getState);
}

/** The active account. Only call from screens behind sign-in. */
export function useSession(): Session {
  const session = use(SessionContext);
  if (!session) throw new Error('useSession must be used while signed in');
  return session;
}
export function useClient(): BitbucketClient {
  const client = use(ClientContext);
  if (!client) throw new Error('useClient must be used while signed in');
  return client;
}

function createQueryClient() {
  const onError = (error: unknown) => {
    // A 401 that survived the refresh attempt means the credentials are dead.
    if (error instanceof ApiError && error.kind === 'unauthorized') expired.forEach((notify) => notify());
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Only retry what might succeed next time.
        retry: (count, error) =>
          count < 2 && error instanceof ApiError && (error.kind === 'network' || error.kind === 'server'),
      },
    },
  });
}

const expired = new Set<() => void>();
/** Runs `listener` when Bitbucket rejects the active account's credentials. */
export function onSessionExpired(listener: () => void): () => void {
  expired.add(listener);
  return () => void expired.delete(listener);
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const { sessions, activeId } = useSessionState();
  useEffect(() => void sessionStore.load(), []);
  const session = sessions.find((s) => s.id === activeId) ?? null;
  // Keyed by account: switching accounts drops the previous one's cached data.
  return (
    <SessionScope key={session?.id ?? 'signed-out'} session={session}>
      {children}
    </SessionScope>
  );
}

/** Client and cache for one account. Tests can render this directly with a demo session. */
export function SessionScope({ session, children }: { session: Session | null; children: ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  const [client] = useState(() => {
    if (!session) return null;
    const { id } = session;
    const latest = () => sessionStore.getState().sessions.find((s) => s.id === id) ?? session;
    return new BitbucketClient(credentialsFor(latest), session.kind === 'demo' ? demoTransport : undefined);
  });
  return (
    <SessionContext value={session}>
      <ClientContext value={client}>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </ClientContext>
    </SessionContext>
  );
}
