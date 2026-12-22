import { API_ORIGIN } from '@/api/client';
import type { Comment, CommitStatus, DiffStat, Project, Repository, Tag } from '@/api/models';
import { daysAgo, hoursAgo } from './clock';
import type { MockDb, MockRepo } from './db';
import type { FileChange, MockCommit, Tree } from './git';
import { created, fail, MockResponse, noContent, paginate, text, type MockRequest, type MockServer } from './server';

const API = `${API_ORIGIN}/2.0`;

interface MockDownload {
  name: string;
  size: number;
  content: string;
  author: string;
  created_on: string;
}

/**
 * Source, commits, branches, tags, forks, downloads and repository CRUD. Behaviour (status codes,
 * messages, escaping) follows what the real API was seen to do, including where the spec differs.
 */
export function registerRepositories(server: MockServer, db: MockDb) {
  /** Keyed "workspace/repo:path". MockGit stores only contents, so file modes live here. */
  const attributes = new Map<string, string[]>();
  /** Everything below is keyed "workspace/repo@hash" or "workspace/repo". */
  const statuses = new Map<string, CommitStatus[]>();
  const comments = new Map<string, Comment[]>();
  const approvals = new Map<string, Set<string>>();
  const downloads = new Map<string, MockDownload[]>();
  const watchers = new Map<string, string[]>();
  let nextCommentId = 9000;

  const at = (repo: MockRepo, hash: string) => `${repo.data.full_name}@${hash}`;
  const now = () => new Date().toISOString();

  // ---- Repository CRUD ----

  const projectFor = (workspace: string, key: string | undefined): Project | undefined => {
    const projects = db.projects.get(workspace) ?? [];
    if (!key) return projects[0];
    const found = projects.find((p) => p.key === key);
    if (!found) throw fail(400, `Project ${key} not found`);
    return found;
  };
  const rejectDuplicate = (workspace: string, slug: string) => {
    if (db.repos.has(`${workspace}/${slug}`)) {
      throw fail(400, 'Repository already exists', { name: [`${workspace} already has a repository with this name.`] });
    }
  };
  const checkSlug = (slug: string) => {
    if (!/^[a-z0-9._-]+$/.test(slug)) {
      throw fail(400, 'Invalid slug. Slugs must be lowercase, alphanumerical, and may also contain underscores, dashes, or dots.');
    }
  };
  const checkVisibility = (project: Project | undefined, isPrivate: boolean) => {
    if (project?.is_private && !isPrivate) throw fail(400, 'Private projects cannot contain public repositories');
  };

  server.on('POST', '/repositories/{workspace}/{repo_slug}', ({ params, body }) => {
    const { slug: workspace } = db.workspace(params.workspace);
    checkSlug(params.repo_slug);
    rejectDuplicate(workspace, params.repo_slug);
    const project = projectFor(workspace, body?.project?.key);
    const is_private = body?.is_private ?? false;
    checkVisibility(project, is_private);
    return db.addRepo(workspace, params.repo_slug, {
      name: body?.name || params.repo_slug,
      description: body?.description ?? '',
      is_private,
      project,
      language: body?.language ?? '',
      fork_policy: body?.fork_policy ?? 'no_public_forks',
      size: 0,
      created_on: now(),
      updated_on: now(),
      mainbranch: { type: 'branch', name: 'main' },
    }).data;
  });

  /** Renaming changes the slug, and with it every URL and every map keyed by it. */
  const rename = (repo: MockRepo, name: string) => {
    const [workspace, oldSlug] = repo.data.full_name.split('/');
    const slug = slugify(name);
    repo.data.name = name;
    if (slug === oldSlug) return;
    checkSlug(slug);
    rejectDuplicate(workspace, slug);
    const from = repo.data.full_name;
    const to = `${workspace}/${slug}`;
    db.repos.delete(from);
    db.repos.set(to, repo);
    repo.data.full_name = to;
    repo.data.slug = slug;
    repo.data.links = linksFor(to);
    for (const map of [attributes, statuses, comments, approvals, downloads, watchers] as Map<string, unknown>[]) {
      for (const [key, value] of [...map]) {
        if (key !== from && !key.startsWith(`${from}:`) && !key.startsWith(`${from}@`)) continue;
        map.delete(key);
        map.set(to + key.slice(from.length), value);
      }
    }
  };

  server.on('PUT', '/repositories/{workspace}/{repo_slug}', ({ params, body }) => {
    const repo = db.repo(params);
    const workspace = repo.data.full_name.split('/')[0];
    const project = body?.project?.key ? projectFor(workspace, body.project.key) : repo.data.project;
    const is_private = body?.is_private ?? repo.data.is_private;
    checkVisibility(project, is_private);
    const fork_policy = body?.fork_policy ?? repo.data.fork_policy;
    if (!is_private && fork_policy !== 'allow_forks') throw fail(400, 'Public repositories must allow forks.');
    if (body?.mainbranch?.name && !repo.git.branches.has(body.mainbranch.name)) throw fail(400, 'Branch not found');
    if (body?.name) rename(repo, body.name);
    Object.assign(repo.data, {
      project,
      is_private,
      fork_policy,
      description: body?.description ?? repo.data.description,
      language: body?.language ?? repo.data.language,
      mainbranch: body?.mainbranch?.name ? { type: 'branch', name: body.mainbranch.name } : repo.data.mainbranch,
      updated_on: now(),
    });
    return repo.data;
  });

  server.on('DELETE', '/repositories/{workspace}/{repo_slug}', ({ params }) => {
    db.repos.delete(db.repo(params).data.full_name);
    return noContent();
  });

  // The create and edit forms need the list. Remove if the workspaces module registers it too.
  server.on('GET', '/workspaces/{workspace}/projects', (request) =>
    paginate(db.projects.get(db.workspace(request.params.workspace).slug) ?? [], request),
  );

  // ---- Forks and watchers ----

  const fork = (source: MockRepo, workspace: string, slug: string, fields: Partial<Repository>) => {
    rejectDuplicate(workspace, slug);
    const { full_name, name, uuid } = source.data;
    const copy = db.addRepo(workspace, slug, {
      description: source.data.description,
      language: source.data.language,
      mainbranch: source.data.mainbranch,
      fork_policy: source.data.fork_policy,
      parent: { type: 'repository', full_name, name, uuid } as Repository,
      ...fields,
    });
    copy.git.commits = new Map(source.git.commits);
    copy.git.branches = new Map(source.git.branches);
    copy.git.tags = new Map(source.git.tags);
    for (const [key, value] of [...attributes]) {
      if (key.startsWith(`${full_name}:`)) attributes.set(copy.data.full_name + key.slice(full_name.length), value);
    }
    return copy;
  };

  server.on('GET', '/repositories/{workspace}/{repo_slug}/forks', (request) => {
    const { uuid } = db.repo(request.params).data;
    return paginate(
      [...db.repos.values()].map((r) => r.data).filter((r) => r.parent?.uuid === uuid),
      request,
    );
  });
  server.on('POST', '/repositories/{workspace}/{repo_slug}/forks', ({ params, body }) => {
    const source = db.repo(params);
    if (source.data.fork_policy === 'no_forks') throw fail(403, 'Forking is disabled for this repository.');
    const workspace = db.workspace(body?.workspace?.slug ?? source.data.full_name.split('/')[0]).slug;
    const name: string = body?.name || source.data.name;
    const project = projectFor(workspace, body?.project?.key);
    const is_private = body?.is_private ?? source.data.is_private;
    checkVisibility(project, is_private);
    const slug = slugify(name);
    checkSlug(slug);
    return created(fork(source, workspace, slug, { name, project, is_private, created_on: now(), updated_on: now() }).data);
  });
  server.on('GET', '/repositories/{workspace}/{repo_slug}/watchers', (request) => {
    const repo = db.repo(request.params);
    return paginate((watchers.get(repo.data.full_name) ?? [db.me]).map((u) => db.account(u)), request);
  });

  // ---- Source ----

  const sizeOf = (content: string) => encodeURIComponent(content).replace(/%../g, '_').length;
  const fileEntry = (repo: MockRepo, commit: MockCommit, filePath: string) => {
    const marks = attributes.get(`${repo.data.full_name}:${filePath}`) ?? [];
    return {
      type: 'commit_file',
      path: filePath,
      escaped_path: filePath,
      size: sizeOf(commit.tree[filePath]),
      mimetype: mimetype(filePath),
      attributes: marks,
      commit: { type: 'commit', hash: commit.hash },
    };
  };
  const directoryEntry = (commit: MockCommit, dir: string) => ({
    type: 'commit_directory',
    path: dir,
    commit: { type: 'commit', hash: commit.hash },
  });

  const source = (request: MockRequest, repo: MockRepo, commit: MockCommit, rawPath: string) => {
    const target = rawPath.replace(/\/+$/, '');
    const meta = request.query.format === 'meta';
    if (target in commit.tree) return meta ? fileEntry(repo, commit, target) : text(commit.tree[target]);
    const prefix = target ? `${target}/` : '';
    const inside = Object.keys(commit.tree).filter((p) => p.startsWith(prefix));
    if (target && !inside.length) throw fail(404, `No such file or directory: ${target}`);
    if (meta) return directoryEntry(commit, target);
    const directories = new Set<string>();
    const files: string[] = [];
    for (const filePath of inside) {
      const rest = filePath.slice(prefix.length);
      if (rest.includes('/')) directories.add(prefix + rest.split('/')[0]);
      else files.push(filePath);
    }
    return paginate<object>(
      [...[...directories].sort().map((d) => directoryEntry(commit, d)), ...files.sort().map((f) => fileEntry(repo, commit, f))],
      request,
    );
  };

  server.on('GET', '/repositories/{workspace}/{repo_slug}/src', (request) => {
    const repo = db.repo(request.params);
    const commit = repo.git.resolve(repo.data.mainbranch?.name ?? 'main');
    if (!commit) throw fail(404, 'This repository is empty and has no main branch');
    return source(request, repo, commit, '');
  });
  server.on('GET', '/repositories/{workspace}/{repo_slug}/src/{commit}/{path}', (request) => {
    const repo = db.repo(request.params);
    // The real API can't tell where a slashed branch name ends, so it only reads the first segment.
    return source(request, repo, db.commitAt(repo, request.params.commit), request.params.path);
  });

  server.on('POST', '/repositories/{workspace}/{repo_slug}/src', ({ params, body }) => {
    const repo = db.repo(params);
    const fields: [string, string][] =
      typeof body === 'string'
        ? body.split('&').map((pair) => pair.split('=').map((v) => decodeURIComponent(v.replace(/\+/g, ' '))) as [string, string])
        : Object.entries(body ?? {}).map(([k, v]) => [k, String(v)]);
    const meta = new Map<string, string>();
    const changes: Record<string, string | null> = {};
    for (const [name, value] of fields) {
      if (name === 'files') changes[value.replace(/^\/+/, '')] = null;
      else if (['message', 'branch', 'parents', 'author'].includes(name)) meta.set(name, value);
      else changes[name.replace(/^\/+/, '')] = value;
    }
    const main = repo.data.mainbranch?.name ?? 'main';
    const empty = !repo.git.branches.size;
    const branch = meta.get('branch') || main;
    if (!isBranchName(branch)) throw fail(400, 'Invalid branch name provided.');
    const parent = meta.get('parents');
    const head = repo.git.branches.get(branch);
    if (parent) {
      const from = db.commitAt(repo, parent).hash;
      if (head && head !== from) {
        throw fail(
          400,
          meta.has('branch')
            ? `The parent commit specified (${parent}) is not the head of branch ${branch}.`
            : `The parent commit specified (${parent}) is not the main branch's head commit.`,
        );
      }
      if (!head) repo.git.branches.set(branch, from);
    } else if (!head && !empty) {
      repo.git.branches.set(branch, repo.git.branches.get(main)!);
    }
    const commit = repo.git.commit(branch, changes, {
      message: meta.get('message') || 'Edited with Bitbucket',
      author: db.me,
      date: now(),
    });
    if (empty) repo.data.mainbranch = { type: 'branch', name: branch };
    repo.data.updated_on = commit.date;
    return new MockResponse(201, '', { location: `${API}/repositories/${repo.data.full_name}/commit/${commit.hash}` });
  });

  // ---- History ----

  const toCommit = (repo: MockRepo, commit: MockCommit) => db.toCommit(repo, commit);
  const touches = (repo: MockRepo, commit: MockCommit, filePath: string) => {
    const target = filePath.replace(/\/+$/, '');
    return repo.git.commitDiff(commit.hash).some((f) => f.path === target || f.path.startsWith(`${target}/`));
  };
  const log = (request: MockRequest, repo: MockRepo, include: string[], exclude: string[]) => {
    const excluded = new Set(exclude.flatMap((ref) => repo.git.log(ref).map((c) => c.hash)));
    const seen = new Map<string, MockCommit>();
    for (const ref of include) for (const c of repo.git.log(db.commitAt(repo, ref).hash)) seen.set(c.hash, c);
    const only = request.query.path;
    const commits = [...seen.values()]
      .filter((c) => !excluded.has(c.hash) && (!only || touches(repo, c, only)))
      .sort((a, b) => b.date.localeCompare(a.date));
    return paginate(
      commits.map((c) => toCommit(repo, c)),
      request,
      { pagelen: 30 },
    );
  };

  server.on('GET', '/repositories/{workspace}/{repo_slug}/commits', (request) => {
    const repo = db.repo(request.params);
    const include = request.queryAll('include');
    return log(request, repo, include.length ? include : [...repo.git.branches.keys()], request.queryAll('exclude'));
  });
  server.on('GET', '/repositories/{workspace}/{repo_slug}/commits/{revision}', (request) => {
    const repo = db.repo(request.params);
    return log(request, repo, [request.params.revision], request.queryAll('exclude'));
  });
  server.on('GET', '/repositories/{workspace}/{repo_slug}/filehistory/{commit}/{path}', (request) => {
    const repo = db.repo(request.params);
    const filePath = request.params.path;
    const commits = repo.git.log(db.commitAt(repo, request.params.commit).hash).filter((c) => touches(repo, c, filePath));
    return paginate(
      commits.map((c) => ({ type: 'commit_file', path: filePath, commit: toCommit(repo, c) })),
      request,
      { pagelen: 50 },
    );
  });

  const participant = (username: string) => ({
    type: 'participant',
    user: db.account(username),
    role: 'PARTICIPANT',
    approved: true,
    state: null,
  });
  const commitFor = (params: Record<string, string>) => {
    const repo = db.repo(params);
    const commit = db.commitAt(repo, params.commit);
    return { repo, commit, key: at(repo, commit.hash) };
  };

  server.on('GET', '/repositories/{workspace}/{repo_slug}/commit/{commit}', ({ params }) => {
    const { repo, commit, key } = commitFor(params);
    return { ...toCommit(repo, commit), participants: [...(approvals.get(key) ?? [])].map(participant) };
  });
  server.on('POST', '/repositories/{workspace}/{repo_slug}/commit/{commit}/approve', ({ params }) => {
    const { key } = commitFor(params);
    const set = approvals.get(key) ?? new Set();
    if (set.has(db.me)) throw fail(409, 'You already approved this commit.');
    approvals.set(key, set.add(db.me));
    return participant(db.me);
  });
  server.on('DELETE', '/repositories/{workspace}/{repo_slug}/commit/{commit}/approve', ({ params }) => {
    const { key } = commitFor(params);
    if (!approvals.get(key)?.delete(db.me)) throw fail(404, "You haven't approved this commit.");
    return noContent();
  });
  server.on('GET', '/repositories/{workspace}/{repo_slug}/commit/{commit}/statuses', (request) =>
    paginate(statuses.get(commitFor(request.params).key) ?? [], request),
  );
  // Pull request state belongs to another module, so ask its routes rather than sharing maps.
  server.on('GET', '/repositories/{workspace}/{repo_slug}/commit/{commit}/pullrequests', (request) => {
    const { repo, commit } = commitFor(request.params);
    const list = server.handle(
      'GET',
      `${API}/repositories/${repo.data.full_name}/pullrequests?state=OPEN&state=MERGED&state=DECLINED&pagelen=50`,
    );
    const pullRequests = list.status === 200 ? (JSON.parse(list.body).values ?? []) : [];
    return paginate(
      pullRequests.filter(
        (pr: { source?: { branch?: { name: string } }; destination?: { branch?: { name: string } }; merge_commit?: { hash: string } }) =>
          pr.merge_commit?.hash === commit.hash ||
          repo.git
            .log(pr.source?.branch?.name ?? '', pr.destination?.branch?.name)
            .some((c) => c.hash === commit.hash),
      ),
      request,
    );
  });

  // ---- Commit comments ----

  const addComment = (key: string, author: string, raw: string, extra: Partial<Comment>, date = now()) => {
    const comment: Comment = {
      type: 'commit_comment',
      id: ++nextCommentId,
      created_on: date,
      updated_on: date,
      content: { raw, markup: 'markdown' },
      user: db.account(author),
      deleted: false,
      ...extra,
    };
    comments.set(key, [...(comments.get(key) ?? []), comment]);
    return comment;
  };
  const ownComment = (params: Record<string, string>) => {
    const { key } = commitFor(params);
    const comment = comments.get(key)?.find((c) => c.id === Number(params.comment_id) && !c.deleted);
    if (!comment) throw fail(404, 'Comment not found');
    if (comment.user?.uuid !== db.account(db.me).uuid) throw fail(403, 'You can only change your own comments.');
    return comment;
  };

  server.on('GET', '/repositories/{workspace}/{repo_slug}/commit/{commit}/comments', (request) =>
    paginate(comments.get(commitFor(request.params).key) ?? [], request),
  );
  server.on('POST', '/repositories/{workspace}/{repo_slug}/commit/{commit}/comments', ({ params, body }) => {
    const { key } = commitFor(params);
    if (!body?.content?.raw?.trim()) throw fail(400, 'Comment is empty');
    return created(
      addComment(key, db.me, body.content.raw, {
        ...(body.inline ? { inline: body.inline } : {}),
        ...(body.parent ? { parent: { id: body.parent.id } } : {}),
      }),
    );
  });
  server.on('PUT', '/repositories/{workspace}/{repo_slug}/commit/{commit}/comments/{comment_id}', ({ params, body }) => {
    const comment = ownComment(params);
    comment.content = { raw: body.content.raw, markup: 'markdown' };
    comment.updated_on = now();
    return comment;
  });
  server.on('DELETE', '/repositories/{workspace}/{repo_slug}/commit/{commit}/comments/{comment_id}', ({ params }) => {
    const comment = ownComment(params);
    comment.deleted = true;
    comment.content = { raw: '', markup: 'markdown' };
    return noContent();
  });

  // ---- Diffs ----

  const changes = (repo: MockRepo, spec: string, request: MockRequest): FileChange[] => {
    const [from, to] = spec.split('..');
    let all: FileChange[];
    if (to === undefined) all = repo.git.commitDiff(db.commitAt(repo, from).hash);
    else {
      // "source..destination": the reverse of git's order.
      const head = db.commitAt(repo, from);
      const other = db.commitAt(repo, to);
      const base: Tree = (request.query.topic === 'false' ? other : repo.git.mergeBase(head.hash, other.hash))?.tree ?? {};
      all = repo.git.diffTrees(base, head.tree);
    }
    const only = request.queryAll('path');
    return only.length ? all.filter((f) => only.includes(f.path)) : all;
  };

  server.on('GET', '/repositories/{workspace}/{repo_slug}/diff/{spec}', (request) => {
    const repo = db.repo(request.params);
    return text(
      changes(repo, request.params.spec, request)
        .map((f) => f.patch)
        .join(''),
    );
  });
  server.on('GET', '/repositories/{workspace}/{repo_slug}/diffstat/{spec}', (request) => {
    const repo = db.repo(request.params);
    const file = (filePath: string) => ({ type: 'commit_file' as const, path: filePath, escaped_path: filePath });
    return paginate<DiffStat>(
      changes(repo, request.params.spec, request).map((f) => ({
        type: 'diffstat',
        status: f.status,
        lines_added: f.added,
        lines_removed: f.removed,
        old: f.status === 'added' ? null : file(f.oldPath),
        new: f.status === 'removed' ? null : file(f.path),
      })),
      request,
      { pagelen: 500 },
    );
  });
  server.on('GET', '/repositories/{workspace}/{repo_slug}/merge-base/{revspec}', ({ params }) => {
    const repo = db.repo(params);
    const [a, b] = params.revspec.split('..');
    const base = repo.git.mergeBase(a, b);
    if (!base) throw fail(404, 'No common ancestor');
    return toCommit(repo, base);
  });

  // ---- Branches and tags ----

  const toTag = (repo: MockRepo, name: string): Tag => {
    const tag = repo.git.tags.get(name);
    if (!tag) throw fail(404, `No tag ${name}`);
    return {
      type: 'tag',
      name,
      message: tag.message,
      date: tag.date,
      tagger: null,
      target: toCommit(repo, db.commitAt(repo, tag.hash)),
    };
  };
  const allBranches = (repo: MockRepo) => [...repo.git.branches.keys()].sort().map((name) => db.toBranch(repo, name));
  const allTags = (repo: MockRepo) => [...repo.git.tags.keys()].sort().map((name) => toTag(repo, name));
  const newRef = (repo: MockRepo, body: { name?: string; target?: { hash?: string } } | undefined, kind: 'Branch' | 'Tag') => {
    const name = body?.name ?? '';
    if (name.includes(' ')) throw fail(400, `${kind} name can't contain ' '`);
    if (!isBranchName(name)) throw fail(400, `Invalid ${kind.toLowerCase()} name`);
    if ((kind === 'Branch' ? repo.git.branches : repo.git.tags).has(name)) throw fail(400, `${kind} "${name}" already exists`);
    return { name, commit: db.commitAt(repo, body?.target?.hash ?? '') };
  };

  server.on('GET', '/repositories/{workspace}/{repo_slug}/refs', (request) => {
    const repo = db.repo(request.params);
    return paginate<object>([...allBranches(repo), ...allTags(repo)], request);
  });
  server.on('GET', '/repositories/{workspace}/{repo_slug}/refs/branches', (request) =>
    paginate(allBranches(db.repo(request.params)), request),
  );
  server.on('GET', '/repositories/{workspace}/{repo_slug}/refs/branches/{name}', ({ params }) => {
    const repo = db.repo(params);
    if (!repo.git.branches.has(params.name)) throw fail(404, `No branch ${params.name}`);
    return db.toBranch(repo, params.name);
  });
  server.on('POST', '/repositories/{workspace}/{repo_slug}/refs/branches', ({ params, body }) => {
    const repo = db.repo(params);
    const { name, commit } = newRef(repo, body, 'Branch');
    repo.git.branches.set(name, commit.hash);
    return created(db.toBranch(repo, name));
  });
  server.on('DELETE', '/repositories/{workspace}/{repo_slug}/refs/branches/{name}', ({ params }) => {
    const repo = db.repo(params);
    if (params.name === repo.data.mainbranch?.name) throw fail(400, 'Cannot delete the main branch');
    if (!repo.git.branches.delete(params.name)) throw fail(404, `No branch ${params.name}`);
    return noContent();
  });
  server.on('GET', '/repositories/{workspace}/{repo_slug}/refs/tags', (request) =>
    paginate(allTags(db.repo(request.params)), request),
  );
  server.on('GET', '/repositories/{workspace}/{repo_slug}/refs/tags/{name}', ({ params }) => toTag(db.repo(params), params.name));
  server.on('POST', '/repositories/{workspace}/{repo_slug}/refs/tags', ({ params, body }) => {
    const repo = db.repo(params);
    const { name, commit } = newRef(repo, body, 'Tag');
    const message = body?.message || `Added tag ${name} for changeset ${commit.hash.slice(0, 12)}`;
    repo.git.tags.set(name, { hash: commit.hash, message, date: now() });
    return created(toTag(repo, name));
  });
  server.on('DELETE', '/repositories/{workspace}/{repo_slug}/refs/tags/{name}', ({ params }) => {
    if (!db.repo(params).git.tags.delete(params.name)) throw fail(404, `No tag ${params.name}`);
    return noContent();
  });

  // ---- Downloads ----

  const downloadsOf = (repo: MockRepo) => downloads.get(repo.data.full_name) ?? [];
  const findDownload = (params: Record<string, string>) => {
    const repo = db.repo(params);
    const found = downloadsOf(repo).find((d) => d.name === params.filename);
    if (!found) throw fail(404, params.filename);
    return { repo, found };
  };

  server.on('GET', '/repositories/{workspace}/{repo_slug}/downloads', (request) => {
    const repo = db.repo(request.params);
    return paginate(
      downloadsOf(repo).map((d) => ({
        type: 'download',
        name: d.name,
        size: d.size,
        downloads: 0,
        created_on: d.created_on,
        user: db.account(d.author),
      })),
      request,
      { sort: '-created_on' },
    );
  });
  server.on('POST', '/repositories/{workspace}/{repo_slug}/downloads', ({ params, body }) => {
    const repo = db.repo(params);
    if (!(body instanceof Uint8Array)) throw fail(406, 'Unsupported Content-Type. Use multiplart/form-data.');
    const upload = parseUpload(body);
    downloads.set(repo.data.full_name, [
      ...downloadsOf(repo).filter((d) => d.name !== upload.name),
      { ...upload, author: db.me, created_on: now() },
    ]);
    return new MockResponse(201, '');
  });
  // The real endpoint redirects to a signed URL; the sample has nowhere to redirect to.
  server.on('GET', '/repositories/{workspace}/{repo_slug}/downloads/{filename}', (request) =>
    text(findDownload(request.params).found.content, 'application/octet-stream'),
  );
  server.on('DELETE', '/repositories/{workspace}/{repo_slug}/downloads/{filename}', ({ params }) => {
    const { repo, found } = findDownload(params);
    downloads.set(
      repo.data.full_name,
      downloadsOf(repo).filter((d) => d !== found),
    );
    return noContent();
  });

  // ---- Sample data ----

  const web = db.repos.get('northwind/storefront-web')!;
  const webName = web.data.full_name;
  web.git.commit('main', SAMPLE_FILES, { message: 'Add brand assets and docs', author: 'mei', date: daysAgo(1) });
  for (const [filePath, marks] of Object.entries(SAMPLE_ATTRIBUTES)) attributes.set(`${webName}:${filePath}`, marks);

  const status = (branch: string, state: CommitStatus['state'], key: string, name: string) => {
    const hash = web.git.branches.get(branch)!;
    const date = hoursAgo(3);
    statuses.set(`${webName}@${hash}`, [
      ...(statuses.get(`${webName}@${hash}`) ?? []),
      { type: 'build', key, name, state, url: 'https://bitbucket.org', refname: branch, created_on: date, updated_on: date },
    ]);
  };
  status('main', 'SUCCESSFUL', 'test', 'Test');
  status('main', 'SUCCESSFUL', 'build', 'Build');
  status('feature/cart-discounts', 'INPROGRESS', 'test', 'Test');
  status('fix/currency-rounding', 'FAILED', 'test', 'Test');

  const discounts = `${webName}@${web.git.branches.get('feature/cart-discounts')!}`;
  const question = addComment(discounts, 'jonas', 'Nice. Do discounts apply before or after tax?', {}, hoursAgo(4));
  addComment(discounts, 'priya', 'Before tax. I will add a test for it.', { parent: { id: question.id } }, hoursAgo(3));
  addComment(discounts, 'sam', 'Should this round per line instead?', { inline: { path: 'src/cart/cart.ts', to: 2 } }, hoursAgo(2));
  approvals.set(discounts, new Set(['jonas']));

  downloads.set(webName, [
    { name: 'release-notes-1.1.0.txt', content: 'Cart improvements.\n', size: 19, author: 'devbot', created_on: daysAgo(2) },
    { name: 'brand-kit.zip', content: 'sample archive\n', size: 2_400_000, author: 'mei', created_on: daysAgo(20) },
  ]);
  watchers.set(webName, ['sam', 'priya', 'jonas', 'mei']);

  const personal = db.projects.get('sam-rivera')![0];
  fork(web, 'sam-rivera', 'storefront-web', {
    project: personal,
    description: 'My experiments with the storefront.',
    updated_on: daysAgo(8),
  });
  db.addRepo('sam-rivera', 'recipe-box', {
    project: personal,
    description: 'Nothing pushed yet.',
    size: 0,
    updated_on: daysAgo(30),
    // As the real API does: an empty repository already names its main branch.
    mainbranch: { type: 'branch', name: 'main' },
  });
}

function slugify(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function linksFor(full_name: string): Repository['links'] {
  return {
    self: { href: `${API}/repositories/${full_name}` },
    html: { href: `https://bitbucket.org/${full_name}` },
    clone: [
      { name: 'https', href: `https://sam@bitbucket.org/${full_name}.git` },
      { name: 'ssh', href: `git@ssh.bitbucket.org:${full_name}.git` },
    ],
  };
}

function isBranchName(name: string): boolean {
  return !!name && !/[\s~^:?*[\\]|\.\.|\/\/|^\/|\/$|\.$/.test(name);
}

const MIME_TYPES: Record<string, string> = {
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  md: 'text/markdown',
  json: 'application/json',
  txt: 'text/plain',
};
const mimetype = (filePath: string) => MIME_TYPES[filePath.slice(filePath.lastIndexOf('.') + 1)] ?? null;

/** Reads the one file out of a multipart body. Decodes only what it needs, so it works without TextDecoder. */
function parseUpload(body: Uint8Array): { name: string; size: number; content: string } {
  const find = (needle: string, from: number) => {
    for (let i = from; i <= body.length - needle.length; i++) {
      let j = 0;
      while (j < needle.length && body[i + j] === needle.charCodeAt(j)) j++;
      if (j === needle.length) return i;
    }
    return -1;
  };
  const utf8 = (bytes: Uint8Array) => {
    try {
      return decodeURIComponent(Array.from(bytes, (b) => `%${b.toString(16).padStart(2, '0')}`).join(''));
    } catch {
      return '';
    }
  };
  const boundary = String.fromCharCode(...body.slice(0, find('\r\n', 0)));
  const start = find('\r\n\r\n', 0) + 4;
  const end = find(`\r\n${boundary}`, start);
  const filename = /filename="([^"]*)"/.exec(utf8(body.slice(0, start)))?.[1];
  if (!filename || end < 0) throw fail(400, 'Bad Request.');
  // Bitbucket tidies names: spaces become underscores, and # and % are dropped.
  return { name: filename.replace(/\s+/g, '_').replace(/[#%]/g, ''), size: end - start, content: utf8(body.slice(start, end)) };
}

const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">
  <rect width="120" height="120" rx="24" fill="#A8420C"/>
  <path d="M32 84V36h10l36 33V36h10v48H78L42 51v33z" fill="#fff"/>
</svg>
`;
const SAMPLE_FILES = {
  'assets/logo.svg': LOGO_SVG,
  'assets/catalogue.db': 'SQLite format 3\u0000\u0010\u0000\u0001\u0001\u0000',
  'assets/hero.psd': 'version https://git-lfs.github.com/spec/v1\noid sha256:4d7a214614ab2935c943f9e0ff69d22eadbb8f32b1258daaa5e2ca24d17e2393\nsize 18234112\n',
  'docs/architecture.md': '# Architecture\n\nThe storefront is a single-page app. Prices are computed in `src/lib/money.ts`.\n\nBack to the [README](../README.md).\n',
  'docs/Launch plan #2 (100% ready).md': '# Launch plan\n\n- [x] Cart\n- [ ] Gift cards\n',
  'docs/latest.md': 'architecture.md',
  'vendor/design-tokens': '9f1c2b7a4e5d6c3b8a0f1e2d3c4b5a6978877665\n',
};
const SAMPLE_ATTRIBUTES: Record<string, string[]> = {
  'assets/catalogue.db': ['binary'],
  'assets/hero.psd': ['lfs'],
  'docs/latest.md': ['link'],
  'vendor/design-tokens': ['subrepository'],
  'scripts/deploy.sh': ['executable'],
};
