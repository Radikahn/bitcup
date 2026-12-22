import { isOAuthRedirect } from '@/auth/oauth';

/** Keeps the OAuth redirect from also being opened as a screen. The sign-in in progress receives it. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string | null {
  return isOAuthRedirect(path) ? null : path;
}
