import type { Credentials } from '@/api/client';
import { ApiError } from '@/api/errors';
import { base64 } from './base64';
import { refreshTokens } from './broker';
import type { OAuthSession, Session } from './session';
import { sessionStore } from './session-store';

/** Renew this long before expiry, so a token can't run out on its way to Bitbucket. */
const RENEW_EARLY_MS = 2 * 60_000;

export const basicAuthorization = (email: string, token: string) => `Basic ${base64(`${email}:${token}`)}`;

function authorizationFor(session: Session | undefined): string | null {
  if (!session || session.kind === 'demo') return null;
  return session.kind === 'oauth' ? `Bearer ${session.accessToken}` : basicAuthorization(session.email, session.token);
}

/** Turns a session into request credentials. Read lazily so renewed tokens are picked up. */
export function credentialsFor(getSession: () => Session | undefined): Credentials {
  return {
    async getAuthorization() {
      const session = getSession();
      if (session?.kind === 'oauth' && session.expiresAt - Date.now() < RENEW_EARLY_MS) {
        try {
          await renew(session);
        } catch (error) {
          const rejected = error instanceof ApiError && error.kind === 'unauthorized';
          // Early renewal can fail harmlessly: the current token still has a moment left.
          if (rejected || session.expiresAt <= Date.now()) throw error;
        }
      }
      return authorizationFor(getSession());
    },
    async onUnauthorized(refused) {
      const session = getSession();
      // Several requests fail together when a token dies. The first renews it; the rest just try again.
      if (authorizationFor(session) !== refused) return true;
      if (session?.kind !== 'oauth') return false;
      try {
        await renew(session);
        return true;
      } catch (error) {
        if (error instanceof ApiError && error.kind === 'unauthorized') return false;
        throw error; // Offline or the broker is down, which doesn't mean the session is over.
      }
    },
  };
}

/**
 * Renewals in progress, by account. A refresh token works once, so two renewals at the same time would
 * end the session. Module-level because an account can briefly have two clients while screens remount.
 */
const renewals = new Map<string, Promise<void>>();
/** Refresh tokens Bitbucket has refused, so a dead session doesn't ask again for every query. */
const refused = new Set<string>();

function renew(session: OAuthSession): Promise<void> {
  let renewal = renewals.get(session.id);
  if (!renewal) {
    renewal = renewOnce(session).finally(() => renewals.delete(session.id));
    renewals.set(session.id, renewal);
  }
  return renewal;
}

async function renewOnce(session: OAuthSession): Promise<void> {
  if (refused.has(session.refreshToken)) throw new ApiError('unauthorized', 'Your sign-in has expired. Sign in again to continue.', 401);
  try {
    await sessionStore.assertWritable(session);
  } catch {
    throw new ApiError('server', "BitCup couldn't save your renewed sign-in on this device. Unlock it and try again.");
  }
  try {
    // Saved before anyone uses it: if the app is killed now, the next launch still has a working token.
    await sessionStore.replaceTokens(session, await refreshTokens(session.refreshToken));
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'unauthorized') refused.add(session.refreshToken);
    throw error;
  }
}
