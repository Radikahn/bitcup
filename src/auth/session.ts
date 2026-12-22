import type { Account } from '@/api/models';

/**
 * A signed-in account. The secrets inside are only ever written to the device keychain.
 * `demo` runs entirely against the in-app sample server and has no credentials.
 */
export type Session = { id: string; user: Account } & (
  | { kind: 'demo' }
  | {
      kind: 'api-token';
      email: string;
      token: string;
      /** What the token may do, when Bitbucket said, without the ":bitbucket" suffix. Feeds the "Token permissions" screen. */
      scopes?: string[];
    }
  | ({ kind: 'oauth' } & OAuthTokens)
);
export type SessionKind = Session['kind'];
export type OAuthSession = Extract<Session, { kind: 'oauth' }>;

export interface OAuthTokens {
  accessToken: string;
  /** Works once: Bitbucket replaces it on every renewal. */
  refreshToken: string;
  expiresAt: number;
}

export interface SessionState {
  /** False until the keychain has been read; the splash screen stays up meanwhile. */
  ready: boolean;
  sessions: Session[];
  activeId: string | null;
  /** Accounts whose credentials Bitbucket has rejected. They stay listed until the user signs in again or out. */
  expiredIds: string[];
}

/** Signing in to the same Bitbucket account again, by either method, replaces its session. */
export function identify(user: Account): { id: string; user: Account } {
  const { type, uuid, display_name, nickname, account_id, links } = user;
  return {
    id: uuid.replace(/[^A-Za-z0-9_-]/g, ''), // keychain keys can't hold the uuid's braces
    // Keychain items should stay small, so only what the app shows is kept.
    user: { type, uuid, display_name, nickname, account_id, links: links?.avatar ? { avatar: links.avatar } : undefined },
  };
}
