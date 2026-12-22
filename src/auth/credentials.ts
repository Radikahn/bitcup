import type { Credentials } from '@/api/client';
import type { Session } from './session';

/** Turns a session into request credentials. Read lazily so renewed tokens are picked up. */
export function credentialsFor(getSession: () => Session | undefined): Credentials {
  return {
    async getAuthorization() {
      const session = getSession();
      if (!session || session.kind === 'demo') return null;
      if (session.kind === 'oauth') return `Bearer ${session.accessToken}`;
      return `Basic ${btoa(`${session.email}:${session.token}`)}`;
    },
    // The auth feature adds OAuth refresh here.
    async onUnauthorized() {
      return false;
    },
  };
}
