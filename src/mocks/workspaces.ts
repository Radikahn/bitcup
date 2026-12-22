import type { Account, Comment, Project, Workspace } from '@/api/models';
import { daysAgo, hoursAgo } from './clock';
import type { MockDb, MockRepo } from './db';
import { created, fail, MockResponse, noContent, paginate, text, type MockRequest, type MockServer } from './server';

const API = 'https://api.bitbucket.org/2.0';
const WEB = 'https://bitbucket.org';

/** Projects, members, code search and snippets. */
export function registerWorkspaces(server: MockServer, db: MockDb) {
  registerProjects(server, db);
  registerMembers(server, db);
  registerCodeSearch(server, db);
  registerSnippets(server, db);
}

function registerProjects(server: MockServer, db: MockDb) {
  const projects = (workspace: string) => {
    const { slug } = db.workspace(workspace);
    if (!db.projects.has(slug)) db.projects.set(slug, []);
    return db.projects.get(slug)!;
  };
  const find = ({ workspace, project_key }: Record<string, string>) => {
    const found = projects(workspace).find((p) => p.key === project_key);
    if (!found) throw fail(404, 'You may not have access to this project or it no longer exists in this workspace.');
    return found;
  };
  const validate = (workspace: string, body: Partial<Project>, current?: Project) => {
    if (body.name !== undefined && !body.name) throw fail(400, 'Bad request', { name: ['This field is required.'] });
    if (body.key !== undefined && !/^[A-Za-z][A-Za-z0-9_]*$/.test(body.key)) {
      throw fail(400, 'Bad request', {
        key: ['Project keys must start with a letter and may only consist of ASCII letters, numbers and underscores (A-Z, a-z, 0-9, _)'],
      });
    }
    if (projects(workspace).some((p) => p !== current && p.key === body.key)) {
      throw fail(400, 'Bad request', { __all__: ['Project with this Workspace and Key already exists.'] });
    }
  };

  server.on('GET', '/workspaces/{workspace}/projects', (request) => paginate(projects(request.params.workspace), request));
  server.on('GET', '/workspaces/{workspace}/projects/{project_key}', ({ params }) => find(params));
  server.on('POST', '/workspaces/{workspace}/projects', ({ params, body }) => {
    if (!body.name || !body.key) throw fail(400, 'Bad request', { [body.name ? 'key' : 'name']: ['This field is required.'] });
    validate(params.workspace, body);
    const project = db.addProject(db.workspace(params.workspace).slug, body.key, body.name, body.description ?? '');
    Object.assign(project, { is_private: body.is_private ?? true, created_on: new Date().toISOString(), updated_on: new Date().toISOString() });
    return created(project);
  });
  server.on('PUT', '/workspaces/{workspace}/projects/{project_key}', ({ params, body }) => {
    const project = find(params);
    validate(params.workspace, body, project);
    const { name, key, description, is_private } = body;
    // Updated in place: repositories hold the same object.
    for (const [field, value] of Object.entries({ name, key, description, is_private })) {
      if (value !== undefined) Object.assign(project, { [field]: value });
    }
    project.updated_on = new Date().toISOString();
    return project;
  });
  server.on('DELETE', '/workspaces/{workspace}/projects/{project_key}', ({ params }) => {
    const project = find(params);
    if ([...db.repos.values()].some((r) => r.data.project?.uuid === project.uuid)) throw fail(403, 'Non-empty project deletion forbidden');
    const all = projects(params.workspace);
    all.splice(all.indexOf(project), 1);
    return noContent();
  });
}

function membersOf(db: MockDb, workspace: Workspace): Account[] {
  if (workspace.slug === 'sam-rivera') return [db.account(db.me)];
  return [...db.accounts.values()].filter((a) => a.type === 'user');
}

function registerMembers(server: MockServer, db: MockDb) {
  const membership = (workspace: Workspace, user: Account) => ({ type: 'workspace_membership', user, workspace });

  server.on('GET', '/workspaces/{workspace}/members', (request) => {
    const workspace = db.workspace(request.params.workspace);
    return paginate(membersOf(db, workspace).map((user) => membership(workspace, user)), request);
  });
  server.on('GET', '/workspaces/{workspace}/members/{member}', ({ params }) => {
    const workspace = db.workspace(params.workspace);
    const user = db.findAccount(params.member);
    if (!membersOf(db, workspace).includes(user)) throw fail(404, `${params.member} is not a member`);
    return membership(workspace, user);
  });
  server.on('GET', '/user/workspaces/{workspace}/permission', ({ params }) => ({
    ...membership(db.workspace(params.workspace), db.account(db.me)),
    permission: 'owner',
  }));
}

// Code search --------------------------------------------------------------------------------

const LANGUAGES: Record<string, string> = {
  go: 'go', json: 'json', md: 'markdown', sh: 'shell', tf: 'terraform', ts: 'typescript', tsx: 'typescript', yaml: 'yaml', yml: 'yaml',
};

interface Candidate {
  repo: MockRepo;
  path: string;
  content: string;
  language: string | null;
}

function glob(pattern: string, flags = ''): RegExp {
  const source = pattern.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${source}$`, flags);
}

function matchesFilter(file: Candidate, filter: any, depth = 1): boolean {
  if (depth > 3) throw fail(400, 'Filters can be nested up to 3 levels deep.');
  if (filter.and) return filter.and.every((f: unknown) => matchesFilter(file, f, depth + 1));
  if (filter.or) return filter.or.some((f: unknown) => matchesFilter(file, f, depth + 1));
  if (filter.not) return !matchesFilter(file, filter.not, depth + 1);
  const { attribute, eq, wildcard } = filter as { attribute: string; eq?: string; wildcard?: string };
  if (wildcard !== undefined && attribute !== 'path' && attribute !== 'repository') throw fail(400, `${attribute} doesn't support wildcard.`);
  const value = (eq ?? wildcard ?? '').toLowerCase();
  const slug = file.repo.data.slug!.toLowerCase();
  switch (attribute) {
    case 'repository':
      return wildcard !== undefined ? glob(wildcard, 'i').test(slug) : slug === value;
    case 'path':
      if (wildcard !== undefined) return glob(wildcard).test(file.path);
      return `/${file.path.toLowerCase()}/`.includes(`/${value.replace(/^\/|\/$/g, '')}/`);
    case 'language':
      return file.language === value;
    case 'extension':
      return file.path.toLowerCase().endsWith(`.${value}`);
    case 'project':
      return [file.repo.data.project?.key, file.repo.data.project?.name].some((p) => p?.toLowerCase() === value);
    case 'forks':
      return value === 'true' ? !!file.repo.data.parent : !file.repo.data.parent;
    case 'branches':
      return true; // only default branches are indexed here
    default:
      throw fail(400, `Unsupported filter attribute: ${attribute}`);
  }
}

/** Up to two lines either side of each run of matches, the way Bitbucket groups them. */
function chunks(content: string, term: string) {
  const lines = content.replace(/\n$/, '').split('\n');
  const needle = term.toLowerCase();
  const word = new RegExp(`(?<![A-Za-z0-9_])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`, 'gi');
  const hits = lines.flatMap((line, i) => (line.toLowerCase().includes(needle) ? [i] : []));
  const spans: [number, number][] = [];
  for (const i of hits) {
    const from = Math.max(0, i - 2);
    const to = Math.min(lines.length - 1, i + 2);
    const last = spans[spans.length - 1];
    if (last && from <= last[1] + 1) last[1] = to;
    else spans.push([from, to]);
  }
  return spans.map(([from, to]) => {
    // Only whole words are marked, so a chunk can match with nothing marked.
    const ranges = lines
      .slice(from, to + 1)
      .flatMap((line, offset) => [...line.matchAll(word)].map((m) => [from + offset + 1, m.index, m.index + m[0].length]));
    return {
      source_code: lines.slice(from, to + 1).join('\n'),
      line_range: { start: from + 1, end: to + 1 },
      matched_line_numbers: [...new Set(ranges.map((r) => r[0]))],
      matched_ranges: ranges,
    };
  });
}

function registerCodeSearch(server: MockServer, db: MockDb) {
  const searches = new Map<string, string>();

  server.on('POST', '/workspaces/{workspace}/codesearch', ({ params, body }) => {
    const { slug } = db.workspace(params.workspace);
    const term: string = body?.query?.search_term ?? '';
    if (!term.trim() || term.length > 1024) throw fail(400, 'query.search_term is required and can be up to 1024 characters.');
    const filters = body.query.filters;
    const signature = JSON.stringify([slug, term, filters ?? null]);
    if (body.request_id && searches.get(body.request_id) !== signature) {
      throw fail(400, 'The next page must repeat the same search term and filters.');
    }
    const id: string = body.request_id ?? `search-${searches.size + 1}`;
    searches.set(id, signature);

    const results = [...db.repos.values()]
      .filter((repo) => repo.data.full_name.startsWith(`${slug}/`) && repo.data.mainbranch)
      .flatMap((repo) => {
        const commit = repo.git.resolve(repo.data.mainbranch!.name);
        return Object.entries(commit?.tree ?? {}).map(([path, content]) => ({
          repo,
          path,
          content,
          language: LANGUAGES[path.split('.').pop()!] ?? null,
          version: commit!.hash,
        }));
      })
      .filter((file) => !filters || matchesFilter(file, filters))
      .map((file) => ({ file, found: chunks(file.content, term) }))
      .filter((r) => r.found.length);

    const size = Math.min(100, Math.max(1, body.config?.max_results ?? 50));
    const start = Number(body.pagination?.next_cursor ?? 0);
    const page = results.slice(start, start + size);
    const repos = [...new Set(page.map((r) => r.file.repo))];
    return {
      id,
      repositories: repos.map(({ data }) => ({ id: data.uuid, url: `${WEB}/${data.full_name}`, host: 'bitbucket.org', ns: slug, name: data.slug })),
      matched_files: page.map(({ file, found }) => ({
        path: file.path,
        name: file.path.split('/').pop(),
        language: file.language,
        url: `${WEB}/${file.repo.data.full_name}/src/${file.version}/${file.path}`,
        repositoryId: file.repo.data.uuid,
        version: file.version,
        branch_or_tag_name: file.repo.data.mainbranch!.name,
        is_default_branch: true,
        matched_chunks: found,
      })),
      pagination: start + size < results.length ? { has_more: true, next_cursor: String(start + size) } : { has_more: false },
      metadata: { total_count: start ? 0 : results.length },
    };
  });
}

// Snippets -----------------------------------------------------------------------------------

interface Revision {
  hash: string;
  date: string;
  author: string;
  files: Record<string, string>;
}
interface MockSnippet {
  id: string;
  workspace: string;
  title: string;
  isPrivate: boolean;
  creator: string;
  created_on: string;
  updated_on: string;
  revisions: Revision[];
  comments: Comment[];
  watchers: Set<string>;
}

/** The fields of a `multipart/form-data` body sent as text. */
export function parseMultipart(body: string): { name: string; filename?: string; value: string }[] {
  const boundary = body.slice(0, body.indexOf('\r\n'));
  if (!boundary.startsWith('--')) throw fail(400, 'Expected a multipart body.');
  return body
    .split(boundary)
    .slice(1, -1)
    .map((part) => {
      const split = part.indexOf('\r\n\r\n');
      const headers = part.slice(0, split);
      return {
        name: /[; ]name="([^"]*)"/.exec(headers)?.[1] ?? '',
        filename: /filename="([^"]*)"/.exec(headers)?.[1],
        value: part.slice(split + 4, -2),
      };
    });
}

function registerSnippets(server: MockServer, db: MockDb) {
  const snippets: MockSnippet[] = [];
  let nextComment = 9000;
  let nextRevision = 0;
  const hash = () => (++nextRevision).toString(16).padStart(7, 'a').padEnd(40, '0');
  const me = () => db.account(db.me);

  const add = (workspace: string, id: string, title: string, creator: string, date: string, files: Record<string, string>, isPrivate = true) => {
    const snippet: MockSnippet = {
      id,
      workspace,
      title,
      isPrivate,
      creator,
      created_on: date,
      updated_on: date,
      revisions: [{ hash: hash(), date, author: creator, files }],
      comments: [],
      watchers: new Set([creator]),
    };
    snippets.push(snippet);
    return snippet;
  };

  const retry = add('northwind', 'Kp7xQd', 'Retry with backoff', 'sam', daysAgo(6), {
    'retry.ts': `export async function retry<T>(run: () => Promise<T>, attempts = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await run();
    } catch (error) {
      if (i >= attempts) throw error;
      await new Promise((resolve) => setTimeout(resolve, 2 ** i * 100));
    }
  }
}
`,
    'README.md': '# Retry\n\nUse it for calls that can safely run twice.\n',
  });
  add('northwind', 'Zr4mLe', 'Find large files in history', 'jonas', daysAgo(20), {
    'large-files.sh': "#!/usr/bin/env bash\ngit rev-list --objects --all | git cat-file --batch-check='%(objectsize) %(rest)' | sort -rn | head\n",
  });
  add('northwind', 'b8NcTw', 'Release checklist', 'priya', daysAgo(40), {
    'checklist.md': '- [ ] Changelog\n- [ ] Tag\n- [ ] Announce\n',
  });
  const comment = (snippet: MockSnippet, user: string, raw: string, date: string, parent?: number): Comment => {
    const value: Comment = {
      type: 'snippet_comment',
      id: ++nextComment,
      created_on: date,
      updated_on: date,
      content: { raw, markup: 'markdown' },
      user: db.account(user),
      deleted: false,
      ...(parent && { parent: { id: parent } }),
    };
    snippet.comments.push(value);
    return value;
  };
  const first = comment(retry, 'priya', 'Should this add jitter? Many clients retrying together can pile up.', daysAgo(5));
  comment(retry, 'sam', 'Good call, I will add it.', hoursAgo(90), first.id);

  const find = ({ workspace, encoded_id }: Record<string, string>) => {
    const { slug } = db.workspace(workspace);
    const found = snippets.find((s) => s.workspace === slug && s.id === encoded_id);
    if (!found) throw fail(404, 'No snippet with that id.');
    return found;
  };
  const own = (snippet: MockSnippet) => {
    if (snippet.creator !== db.me) throw fail(403, 'Only the creator can change this snippet.');
    return snippet;
  };

  const summary = (s: MockSnippet) => ({
    type: 'snippet',
    id: s.id,
    title: s.title,
    scm: 'git',
    is_private: s.isPrivate,
    created_on: s.created_on,
    updated_on: s.updated_on,
    owner: { type: 'team', uuid: db.workspace(s.workspace).uuid, display_name: s.workspace },
    links: {
      self: { href: `${API}/snippets/${s.workspace}/${s.id}` },
      html: { href: `${WEB}/${s.workspace}/workspace/snippets/${s.id}` },
    },
  });
  const full = (s: MockSnippet, revision = s.revisions[0]) => ({
    ...summary(s),
    creator: db.account(s.creator),
    files: Object.fromEntries(
      Object.keys(revision.files).map((name) => [
        name,
        { links: { self: { href: `${API}/snippets/${s.workspace}/${s.id}/${revision.hash}/files/${encodeURIComponent(name)}` } } },
      ]),
    ),
  });
  const revisionOf = (s: MockSnippet, node: string) => {
    const found = s.revisions.find((r) => r.hash === node);
    if (!found) throw fail(404, 'No such revision.');
    return found;
  };

  /** Applies a form to a snippet's metadata and returns the resulting files. */
  const apply = (s: MockSnippet, body: unknown, files: Record<string, string>) => {
    const parts = parseMultipart(String(body));
    const next = { ...files };
    for (const part of parts) {
      if (part.name === 'title') s.title = part.value;
      else if (part.name === 'is_private') s.isPrivate = part.value === 'true';
      else if (part.name === 'files') delete next[part.value];
    }
    for (const part of parts) if (part.name === 'file' && part.filename) next[part.filename] = part.value;
    return next;
  };
  // The personal workspace is on a Free plan: creating answers 402 in plain text, and the list
  // has that sentence where a snippet should be.
  const FREE = 'sam-rivera';
  const FREE_MESSAGE = 'A workspace on a Free plan does not support snippets. Upgrade to a Standard or Premium plan.';

  const create = ({ params, body }: MockRequest) => {
    const { slug } = db.workspace(params.workspace);
    if (slug === FREE) throw new MockResponse(402, FREE_MESSAGE, { 'content-type': 'text/html' });
    const now = new Date().toISOString();
    const snippet = add(slug, `n${hash().slice(0, 7)}`, '', db.me, now, {});
    snippet.revisions[0].files = apply(snippet, body, {});
    snippets.unshift(...snippets.splice(snippets.indexOf(snippet), 1));
    return created(full(snippet));
  };

  server.on('GET', '/snippets/{workspace}', (request) => {
    const { slug } = db.workspace(request.params.workspace);
    if (slug === FREE) return { values: [FREE_MESSAGE], pagelen: 10, page: 1, size: 1 };
    // Like Bitbucket, lists omit the creator unless asked, and ignore `q`.
    const withCreator = request.query.fields?.includes('values.creator');
    const items = snippets
      .filter((s) => s.workspace === slug)
      .map((s) => ({ ...summary(s), ...(withCreator && { creator: db.account(s.creator) }) }));
    return paginate(items, { ...request, query: { ...request.query, q: undefined } });
  });
  server.on('POST', '/snippets/{workspace}', create);
  server.on('GET', '/snippets/{workspace}/{encoded_id}', ({ params }) => full(find(params)));
  server.on('PUT', '/snippets/{workspace}/{encoded_id}', ({ params, body }) => {
    const snippet = own(find(params));
    const now = new Date().toISOString();
    const files = apply(snippet, body, snippet.revisions[0].files);
    snippet.revisions.unshift({ hash: hash(), date: now, author: db.me, files });
    snippet.updated_on = now;
    return full(snippet);
  });
  server.on('DELETE', '/snippets/{workspace}/{encoded_id}', ({ params }) => {
    snippets.splice(snippets.indexOf(own(find(params))), 1);
    return noContent();
  });
  server.on('GET', '/snippets/{workspace}/{encoded_id}/commits', (request) => {
    const snippet = find(request.params);
    return paginate(
      snippet.revisions.map((r) => ({
        hash: r.hash,
        date: r.date,
        author: { raw: db.account(r.author).display_name, user: db.account(r.author) },
        message: 'message\n',
      })),
      request,
      { pagelen: 30 },
    );
  });
  server.on('GET', '/snippets/{workspace}/{encoded_id}/{node_id}', ({ params }) => {
    const snippet = find(params);
    return full(snippet, revisionOf(snippet, params.node_id));
  });
  server.on('GET', '/snippets/{workspace}/{encoded_id}/{node_id}/files/{path}', ({ params }) => {
    const content = revisionOf(find(params), params.node_id).files[params.path];
    if (content === undefined) throw fail(404, 'No such file.');
    return text(content);
  });

  const commentOf = (snippet: MockSnippet, id: string) => {
    const found = snippet.comments.find((c) => String(c.id) === id && !c.deleted);
    if (!found) throw fail(404, 'No such comment.');
    return found;
  };
  const ownComment = (params: Record<string, string>) => {
    const found = commentOf(find(params), params.comment_id);
    if (found.user?.uuid !== me().uuid) throw fail(403, "You can't change someone else's comment.");
    return found;
  };
  server.on('GET', '/snippets/{workspace}/{encoded_id}/comments', (request) => {
    const all = find(request.params).comments;
    // Deleted comments stay only while they have replies.
    return paginate(all.filter((c) => !c.deleted || all.some((r) => r.parent?.id === c.id && !r.deleted)), request);
  });
  server.on('POST', '/snippets/{workspace}/{encoded_id}/comments', ({ params, body }) => {
    if (!body?.content?.raw) throw fail(400, 'content.raw is required.');
    return created(comment(find(params), db.me, body.content.raw, new Date().toISOString(), body.parent?.id));
  });
  server.on('PUT', '/snippets/{workspace}/{encoded_id}/comments/{comment_id}', ({ params, body }) => {
    const found = ownComment(params);
    found.content = { raw: body.content.raw, markup: 'markdown' };
    found.updated_on = new Date().toISOString();
    return found;
  });
  server.on('DELETE', '/snippets/{workspace}/{encoded_id}/comments/{comment_id}', ({ params }) => {
    const found = ownComment(params);
    found.deleted = true;
    found.content = { raw: '', markup: 'markdown' };
    return noContent();
  });

  server.on('GET', '/snippets/{workspace}/{encoded_id}/watch', ({ params }) =>
    find(params).watchers.has(db.me) ? noContent() : fail(404, 'You do not have a watch on this snippet.'),
  );
  server.on('PUT', '/snippets/{workspace}/{encoded_id}/watch', ({ params }) => {
    find(params).watchers.add(db.me);
    return noContent();
  });
  server.on('DELETE', '/snippets/{workspace}/{encoded_id}/watch', ({ params }) => {
    find(params).watchers.delete(db.me);
    return noContent();
  });
}
