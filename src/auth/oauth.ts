import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';

import { BitbucketClient } from '@/api/client';
import type { Account } from '@/api/models';
import { base64Url, toUrlSafe } from './base64';
import { brokerUrl, exchangeCode } from './broker';
import { identify, type OAuthSession } from './session';
import { withTimeLimit } from './time-limit';

const REDIRECT = 'bitcup://oauth';

export const isOAuthAvailable = () => brokerUrl() !== null;

/**
 * Signs in on Bitbucket's own page. Returns null when the person backs out.
 *
 * `fresh` ignores who is signed in to the browser. Without it, adding a second account would silently
 * pick the first one again.
 */
export async function signInWithOAuth({ fresh }: { fresh: boolean }): Promise<OAuthSession | null> {
  const broker = brokerUrl();
  if (!broker) throw new Error('OAuth is not configured in this build.');
  // PKCE: the broker only hands tokens to whoever knows the verifier, so another app that catches the
  // bitcup:// redirect gains nothing.
  const verifier = base64Url(Crypto.getRandomBytes(32));
  const challenge = toUrlSafe(
    await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 }),
  );
  const state = base64Url(Crypto.getRandomBytes(24));

  const result = await WebBrowser.openAuthSessionAsync(
    `${broker}/authorize?code_challenge=${challenge}&code_challenge_method=S256&state=${state}`,
    REDIRECT,
    { preferEphemeralSession: fresh },
  );
  if (result.type !== 'success') return null;

  const params = redirectParams(result.url);
  // A redirect we didn't ask for could sign the person in to somebody else's account.
  if (!params || params.get('state') !== state) throw new Error("That sign-in didn't come from BitCup. Try again.");
  const error = params.get('error');
  if (error === 'access_denied') return null;
  if (error === 'expired') throw new Error('Signing in took too long. Try again.');
  const code = params.get('code');
  if (error || !code) throw new Error("Bitbucket couldn't complete the sign-in. Try again in a moment.");

  const tokens = await exchangeCode(code, verifier);
  const client = new BitbucketClient({ getAuthorization: async () => `Bearer ${tokens.accessToken}`, onUnauthorized: async () => false });
  const user = await withTimeLimit(30_000, (signal) => client.get<Account>('/user', { signal }));
  return { ...identify(user), kind: 'oauth', ...tokens };
}

/** Whether a deep link is an OAuth redirect. Those belong to the sign-in in progress, not to the router. */
export const isOAuthRedirect = (url: string) => /^bitcup:\/{2,3}oauth\/?(\?|#|$)/i.test(url);

function redirectParams(url: string): URLSearchParams | null {
  return isOAuthRedirect(url) ? new URLSearchParams(url.split('#')[0].split('?')[1] ?? '') : null;
}
