import type { Transport } from '@/api/client';
import type { Session } from '@/auth/session';
import { createMockBitbucket } from './index';

let mock: ReturnType<typeof createMockBitbucket> | undefined;
const getMock = () => (mock ??= createMockBitbucket());

/** Serves the in-app sample data. Nothing leaves the device; changes last until the app restarts or the demo is started again. */
export const demoTransport: Transport = (url, init) => getMock().server.transport(120)(url, init);

/** Starts the demo afresh. */
export function demoSession(): Session {
  mock = createMockBitbucket();
  const { db } = mock;
  return { id: 'demo', kind: 'demo', user: db.account(db.me) };
}
