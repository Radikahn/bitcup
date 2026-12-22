import type { Account } from '@/api/models';

/**
 * A signed-in account. The secrets inside are only ever written to the device keychain.
 * `demo` runs entirely against the in-app sample server and has no credentials.
 */
export type Session = { id: string; user: Account } & (
  | { kind: 'demo' }
  | { kind: 'api-token'; email: string; token: string }
  | { kind: 'oauth'; accessToken: string; refreshToken: string; expiresAt: number }
);
export type SessionKind = Session['kind'];

export interface SessionState {
  /** False until the keychain has been read; the splash screen stays up meanwhile. */
  ready: boolean;
  sessions: Session[];
  activeId: string | null;
}
