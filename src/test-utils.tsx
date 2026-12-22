import { renderRouter } from 'expo-router/testing-library';

import { BitbucketClient, type Transport } from '@/api/client';
import { sessionStore } from '@/auth/session-store';
import { createMockBitbucket } from '@/mocks';
import { demoSession } from '@/mocks/demo';

/** A client talking to a fresh sample server, for testing API functions and mock routes. */
export function mockClient(): { client: BitbucketClient } & ReturnType<typeof createMockBitbucket> {
  const mock = createMockBitbucket();
  const credentials = { getAuthorization: async () => null, onUnauthorized: async () => false };
  return { client: new BitbucketClient(credentials, mock.server.transport()), ...mock };
}

/** A client with a scripted transport, for error paths. */
export function clientWith(transport: Transport): BitbucketClient {
  return new BitbucketClient({ getAuthorization: async () => 'Bearer test', onUnauthorized: async () => false }, transport);
}

/** Renders the real app signed in to the demo account, at a given URL. */
export async function renderApp(initialUrl = '/') {
  await sessionStore.signIn(demoSession());
  return renderRouter('./src/app', { initialUrl });
}
