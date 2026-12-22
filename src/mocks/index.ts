import { registerCore } from './core';
import { MockDb } from './db';
import { registerPipelines } from './pipelines';
import { registerPullRequests } from './pull-requests';
import { registerRepositories } from './repositories';
import { MockServer } from './server';
import { registerSettings } from './settings';
import { registerWorkspaces } from './workspaces';

/** A fresh, fully seeded Bitbucket. Tests create one each; demo mode shares one. */
export function createMockBitbucket(): { server: MockServer; db: MockDb } {
  const db = new MockDb();
  const server = new MockServer();
  registerCore(server, db);
  registerRepositories(server, db);
  registerPullRequests(server, db);
  registerPipelines(server, db);
  registerWorkspaces(server, db);
  registerSettings(server, db);
  return { server, db };
}
