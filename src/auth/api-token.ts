import { BitbucketClient } from '@/api/client';
import { ApiError } from '@/api/errors';
import type { Account } from '@/api/models';
import { basicAuthorization } from './credentials';
import { identify, type Session } from './session';
import { withTimeLimit } from './time-limit';

export const API_TOKENS_URL = 'https://id.atlassian.com/manage-profile/security/api-tokens';

/** A sign-in problem the person can fix, and which field it's about. */
export class SignInError extends Error {
  constructor(
    message: string,
    readonly field?: 'email' | 'token',
  ) {
    super(message);
  }
}

const clientWith = (authorization: string) =>
  new BitbucketClient({ getAuthorization: async () => authorization, onUnauthorized: async () => false });

/** Checks an API token with Bitbucket. Returns a session to save, or throws; nothing is stored here. */
export async function verifyApiToken(rawEmail: string, rawToken: string): Promise<Extract<Session, { kind: 'api-token' }>> {
  const email = rawEmail.trim().normalize('NFC');
  // Copying from a web page or a message can bring line breaks along. Tokens never contain any.
  const token = rawToken.replace(/\s+/g, '');
  if (!/^[^\s@:]+@[^\s@:]+$/.test(email)) throw new SignInError('Enter the email address of your Atlassian account.', 'email');
  if (!token) throw new SignInError('Paste your API token.', 'token');
  if (token.startsWith('ATBB')) {
    throw new SignInError("That's an app password, which Bitbucket no longer accepts. Create an API token instead.", 'token');
  }

  try {
    const { response, body } = await withTimeLimit(30_000, async (signal) => {
      const response = await clientWith(basicAuthorization(email, token)).send('GET', '/user', undefined, { signal });
      return { response, body: await response.text() };
    });
    const scopes = response.headers
      .get('x-oauth-scopes')
      ?.split(',')
      // The shared suffix would take the keychain item close to the 2 KB some iOS versions allow.
      .map((scope) => scope.trim().replace(/:bitbucket$/, ''))
      .filter(Boolean);
    return { ...identify(JSON.parse(body) as Account), kind: 'api-token', email, token, scopes };
  } catch (error) {
    if (!(error instanceof ApiError)) throw new SignInError('Bitbucket sent an unexpected answer. Try again in a moment.');
    if (error.kind === 'unauthorized') throw await explainRefusal(token);
    if (error.kind === 'forbidden') {
      throw new SignInError("This token can't read your profile. Create one that includes the read:user:bitbucket scope.", 'token');
    }
    throw error;
  }
}

/** Bitbucket answers a wrong email and a wrong token alike, but as a bearer token the email isn't involved. */
async function explainRefusal(token: string): Promise<SignInError> {
  try {
    // Short, because this only decides which message to show.
    await withTimeLimit(8_000, (signal) => clientWith(`Bearer ${token}`).send('GET', '/user', undefined, { signal }));
  } catch (error) {
    if (!(error instanceof ApiError && error.kind === 'forbidden')) {
      return new SignInError(
        "Bitbucket didn't accept this token. Check that it was copied in full, hasn't expired, and was created with scopes for Bitbucket.",
        'token',
      );
    }
  }
  return new SignInError('This token belongs to a different email address. Use the one you sign in to Atlassian with.', 'email');
}
