import type { WorkspaceAccess } from '@/api/models';
import type { MockDb } from './db';
import { fail, paginate, type MockServer } from './server';

/** Endpoints every feature relies on. Feature-specific ones live beside this file. */
export function registerCore(server: MockServer, db: MockDb) {
  server.on('GET', '/user', () => db.account(db.me));
  server.on('GET', '/users/{selected_user}', ({ params }) => db.findAccount(params.selected_user));
  server.on('GET', '/user/workspaces', (request) =>
    paginate<WorkspaceAccess>(
      // The real endpoint sends a trimmed workspace: no name.
      [...db.workspaces.values()].map(({ uuid, slug, links }) => ({
        type: 'workspace_access',
        administrator: true,
        workspace: { type: 'workspace_base', uuid, slug, links },
      })),
      request,
    ),
  );
  server.on('GET', '/workspaces/{workspace}', ({ params }) => db.workspace(params.workspace));
  server.on('GET', '/repositories/{workspace}', (request) => {
    const { slug } = db.workspace(request.params.workspace);
    const repos = [...db.repos.values()].map((r) => r.data).filter((r) => r.full_name.startsWith(`${slug}/`));
    return paginate(repos, request);
  });
  server.on('GET', '/repositories/{workspace}/{repo_slug}', ({ params }) => {
    const repo = db.repo(params);
    if (repo.copying) {
      repo.copying = false;
      throw fail(403, 'Repository currently not available.');
    }
    return repo.data;
  });
}
