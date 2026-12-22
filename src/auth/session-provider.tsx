import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createContext, use, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';

import { BitbucketClient } from '@/api/client';
import { ApiError, isTimeout } from '@/api/errors';
import { demoTransport } from '@/mocks/demo';
import { credentialsFor } from './credentials';
import { ExpiredSessionPrompt } from './expired-session-prompt';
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

function createClient(session: Session | null): BitbucketClient | null {
  if (!session) return null;
  const { id } = session;
  const latest = () => sessionStore.getState().sessions.find((s) => s.id === id) ?? session;
  return new BitbucketClient(credentialsFor(latest), session.kind === 'demo' ? demoTransport : undefined);
}

function createQueryClient(session: Session | null, client: BitbucketClient | null) {
  const onError = (error: unknown) => {
    if (error instanceof ApiError && error.kind === 'unauthorized' && session && client) void checkExpired(session.id, client);
  };
  return new QueryClient({
    queryCache: new QueryCache({ onError }),
    mutationCache: new MutationCache({ onError }),
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // Only retry what might succeed next time. A timeout has already kept people waiting.
        retry: (count, error) =>
          count < (isTimeout(error) ? 1 : 2) && error instanceof ApiError && (error.kind === 'network' || error.kind === 'server'),
      },
    },
  });
}

const checking = new Set<string>();
/**
 * Bitbucket also answers 401 when a token is fine but an endpoint doesn't take that kind ("invalid,
 * expired, or not supported for this endpoint"), so one refusal isn't proof. /user takes every kind.
 */
async function checkExpired(id: string, client: BitbucketClient) {
  if (checking.has(id) || sessionStore.getState().expiredIds.includes(id)) return;
  checking.add(id);
  try {
    await client.get('/user');
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'unauthorized') sessionStore.markExpired(id);
  } finally {
    checking.delete(id);
  }
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const { sessions, activeId } = useSessionState();
  useEffect(() => void sessionStore.load(), []);
  const session = sessions.find((s) => s.id === activeId) ?? null;
  // Keyed by account: switching accounts drops the previous one's cached data.
  return (
    <SessionScope key={session?.id ?? 'signed-out'} session={session}>
      {children}
      <ExpiredSessionPrompt />
    </SessionScope>
  );
}

/** Client and cache for one account. Tests can render this directly with a demo session. */
export function SessionScope({ session, children }: { session: Session | null; children: ReactNode }) {
  const [{ client, queryClient }] = useState(() => {
    const client = createClient(session);
    return { client, queryClient: createQueryClient(session, client) };
  });

  const { expiredIds } = useSessionState();
  const expired = session !== null && expiredIds.includes(session.id);
  const wasExpired = useRef(expired);
  useEffect(() => {
    // Signed in again: reload whatever failed in the meantime.
    if (wasExpired.current && !expired) {
      void queryClient.refetchQueries({ type: 'active', predicate: (query) => query.state.status === 'error' });
    }
    wasExpired.current = expired;
  }, [expired, queryClient]);

  return (
    <SessionContext value={session}>
      <ClientContext value={client}>
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </ClientContext>
    </SessionContext>
  );
}
