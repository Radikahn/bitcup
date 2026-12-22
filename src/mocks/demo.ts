import type { Transport } from '@/api/client';
import type { Session } from '@/auth/session';
import { createMockBitbucket } from './index';

let mock: ReturnType<typeof createMockBitbucket> | undefined;
const getMock = () => (mock ??= createMockBitbucket());

/** Serves the in-app sample data. Nothing leaves the device; changes last until the app restarts. */
export const demoTransport: Transport = (url, init) => getMock().server.transport(120)(url, init);

export function demoSession(): Session {
  const { db } = getMock();
  return { id: 'demo', kind: 'demo', user: db.account(db.me) };
}
