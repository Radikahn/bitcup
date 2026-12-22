import type { Account, Project } from '@/api/models';
import { branchingProblems, type BranchingSettings } from '@/features/settings/branching';
import { isPrivateKey, publicKeyProblem, sshFingerprint } from '@/features/settings/public-keys';
import { restrictionKind, type Restriction } from '@/features/settings/restrictions';
import type { AccessKey, DefaultReviewer, Group, GpgKey, HookEvent, OverrideSettings, Permission, SshKey, Webhook } from '@/features/settings/types';
import { daysAgo, hoursAgo } from './clock';
import type { MockDb } from './db';
import { created, fail, noContent, paginate, type MockRequest, type MockServer } from './server';

/** Repository, project and workspace administration, and SSH/GPG keys. */

type Grants = { users: Map<string, Permission>; groups: Map<string, Permission> };
type StoredHook = Webhook & { secret?: string };

/**
 * Everything is keyed by scope: "workspace", "workspace/repo" or "workspace/PROJECTKEY"
 * (project keys are upper case, repository slugs lower case).
 */
function createState(db: MockDb) {
  const uuid = (username: string) => db.account(username).uuid;
  const grants = (users: [string, Permission][], groups: [string, Permission][] = []): Grants => ({
    users: new Map(users.map(([u, p]) => [uuid(u), p])),
    groups: new Map(groups),
  });
  const developers = db.uuid();
  const administrators = db.uuid();
  const groups = new Map<string, Group & { members: string[] }>(
    [
      { slug: developers, name: 'Developers', members: ['sam', 'priya', 'jonas', 'mei'].map(uuid) },
      { slug: administrators, name: 'Administrators', members: [uuid('sam')] },
    ].map((g) => [g.slug, g]),
  );
  const branching = (): BranchingSettings => ({
    development: { name: null, use_mainbranch: true },
    production: { name: null, use_mainbranch: true, enabled: false },
    branch_types: (['feature', 'bugfix', 'release', 'hotfix'] as const).map((kind) => ({ kind, enabled: true, prefix: `${kind}/` })),
  });
  const deployKey = (id: number, label: string, seed: number, used?: string): AccessKey => ({
    id,
    label,
    key: mockSshKey(seed),
    comment: '',
    created_on: daysAgo(120),
    last_used: used ?? null,
  });
  const hook = (fields: Partial<StoredHook> & Pick<StoredHook, 'url' | 'events'>): StoredHook => ({
    uuid: db.uuid(),
    description: '',
    active: true,
    ...fields,
  });

  return {
    /** Scopes the demo user isn't an admin of, for trying the non-admin screens. */
    notAdmin: new Set<string>(),
    /** Turn off to get the errors of a workspace on the free plan. */
    premium: true,
    nextId: 100,
    groups,
    permissions: new Map<string, Grants>([
      ['northwind/storefront-web', grants([['sam', 'admin'], ['priya', 'write'], ['jonas', 'write'], ['mei', 'read']], [[developers, 'write'], [administrators, 'admin']])],
      ['northwind/payments-api', grants([['sam', 'admin'], ['jonas', 'admin'], ['mei', 'write']])],
      ['northwind/STORE', grants([['sam', 'admin'], ['priya', 'create-repo']], [[developers, 'write']])],
      ['northwind/PLAT', grants([['sam', 'admin'], ['jonas', 'admin']])],
    ]),
    restrictions: new Map<string, Restriction[]>([
      [
        'northwind/storefront-web',
        [
          { id: 1, kind: 'push', branch_match_kind: 'glob', pattern: 'main', users: [], groups: [{ slug: administrators, name: 'Administrators' }] },
          { id: 2, kind: 'force', branch_match_kind: 'glob', pattern: 'main' },
          { id: 3, kind: 'delete', branch_match_kind: 'glob', pattern: 'main' },
          { id: 4, kind: 'require_approvals_to_merge', branch_match_kind: 'glob', pattern: 'main', value: 1 },
          { id: 5, kind: 'require_passing_builds_to_merge', branch_match_kind: 'glob', pattern: 'main', value: 1 },
          { id: 6, kind: 'delete', branch_match_kind: 'branching_model', branch_type: 'release' },
        ],
      ],
    ]),
    projectBranching: new Map<string, BranchingSettings>(),
    repoBranching: new Map<string, BranchingSettings>(),
    overrides: new Map<string, OverrideSettings>(),
    branching,
    reviewers: new Map<string, string[]>([
      ['northwind/storefront-web', [uuid('priya')]],
      ['northwind/STORE', [uuid('mei')]],
    ]),
    hooks: new Map<string, StoredHook[]>([
      [
        'northwind/storefront-web',
        [
          hook({ description: 'Chat notifications', url: 'https://hooks.example.com/storefront', events: ['pullrequest:created', 'pullrequest:fulfilled'], secret: 'demo' }),
          hook({ description: 'Old build server', url: 'http://build.example.com/bitbucket', events: ['repo:push'], active: false }),
        ],
      ],
      ['northwind', [hook({ description: 'Audit log', url: 'https://audit.example.com/events', events: ['repo:created', 'repo:deleted'], secret: 'demo' })]],
    ]),
    deployKeys: new Map<string, AccessKey[]>([
      ['northwind/storefront-web', [deployKey(1, 'Production deploy server', 1, hoursAgo(6))]],
      ['northwind/STORE', [deployKey(2, 'Release pipeline', 2, daysAgo(2))]],
    ]),
    sshKeys: new Map<string, SshKey[]>([
      [
        uuid('sam'),
        [
          sshKey(db.uuid(), 'MacBook Pro', mockSshKey(3), daysAgo(200), hoursAgo(9)),
          sshKey(db.uuid(), 'Old desktop', mockSshKey(4), daysAgo(700), null),
        ],
      ],
    ]),
    gpgKeys: new Map<string, GpgKey[]>([
      [uuid('sam'), [{ fingerprint: '3f2a9c1d7b6e4a0f8c5d2e1b9a7f6c4d3e2b1a09', key_id: '9a7f6c4d3e2b1a09', name: 'Sam Rivera (signing)', added_on: daysAgo(150), last_used: daysAgo(1) }]],
    ]),
  };
}

const states = new WeakMap<MockDb, ReturnType<typeof createState>>();
/** The sample server's settings, for tests to inspect or change. */
export function settingsState(db: MockDb) {
  let state = states.get(db);
  if (!state) states.set(db, (state = createState(db)));
  return state;
}

/** A well-formed but meaningless public key. */
export function mockSshKey(seed: number): string {
  const part = (bytes: number[]) => [0, 0, 0, bytes.length, ...bytes];
  const type = [...'ssh-ed25519'].map((c) => c.charCodeAt(0));
  const data = Array.from({ length: 32 }, (_, i) => (seed * 37 + i * 11) % 256);
  return `ssh-ed25519 ${btoa(String.fromCharCode(...part(type), ...part(data)))}`;
}

function sshKey(uuid: string, label: string, key: string, created_on: string, last_used: string | null): SshKey {
  return { uuid, label, key, comment: '', created_on, last_used, expires_on: null, fingerprint: sshFingerprint(key).replace('SHA256:', '') };
}

const badField = (field: string, message: string) => fail(400, `${field}: ${message}`, { [field]: [message] });

export function registerSettings(server: MockServer, db: MockDb) {
  const state = () => settingsState(db);
  const list = <T>(map: Map<string, T[]>, key: string) => map.get(key) ?? map.set(key, []).get(key)!;
  const publicAccount = (uuid: string): Account => db.findAccount(uuid);

  function requireAdmin(key: string) {
    const [workspace] = key.split('/');
    if (state().notAdmin.has(key) || state().notAdmin.has(workspace)) throw fail(403, 'You must be an administrator to do that.');
  }
  function findProject(workspace: string, key: string): Project {
    db.workspace(workspace);
    const project = db.projects.get(workspace)?.find((p) => p.key === key);
    if (!project) throw fail(404, `No project with key '${key}' in ${workspace}.`);
    return project;
  }
  /** The scope a request addresses, after checking it exists and the caller administers it. */
  function scope({ params }: MockRequest): string {
    let key: string;
    if (params.repo_slug) key = db.repo(params).data.full_name;
    else if (params.project_key) key = `${params.workspace}/${findProject(params.workspace, params.project_key).key}`;
    else key = db.workspace(params.workspace).slug;
    requireAdmin(key);
    return key;
  }
  const projectOf = (repoKey: string) => {
    const [workspace, slug] = repoKey.split('/');
    const project = db.repo({ workspace, repo_slug: slug }).data.project;
    return `${workspace}/${project?.key}`;
  };

  const REPO = '/repositories/{workspace}/{repo_slug}';
  const PROJECT = '/workspaces/{workspace}/projects/{project_key}';

  // Workspaces owns the screens for these; registered here too so settings work on their own.
  server.on('GET', '/workspaces/{workspace}/projects', (request) => paginate(db.projects.get(db.workspace(request.params.workspace).slug) ?? [], request));
  server.on('GET', '/workspaces/{workspace}/members', (request) => {
    db.workspace(request.params.workspace);
    return paginate([...db.accounts.values()].filter((a) => a.type === 'user').map((user) => ({ type: 'workspace_membership', user })), request);
  });

  // Permissions
  const grantsFor = (key: string): Grants => state().permissions.get(key) ?? state().permissions.set(key, { users: new Map(), groups: new Map() }).get(key)!;
  for (const base of [REPO, PROJECT]) {
    const levels = base === REPO ? ['read', 'write', 'admin'] : ['read', 'write', 'create-repo', 'admin'];
    for (const type of ['users', 'groups'] as const) {
      const param = type === 'groups' ? 'group_slug' : 'selected_user_id';
      const one = `${base}/permissions-config/${type}/{${param}}`;
      const identify = (id: string) => {
        if (type === 'users') return { user: db.findAccount(id) };
        const group = state().groups.get(id);
        if (!group) throw fail(400, `${id} is not a valid UUID, remember to use the uuid as the group slug.`);
        return { group: { slug: group.slug, name: group.name } };
      };
      const entry = (key: string, id: string) => {
        const who = identify(id);
        const stored = type === 'users' ? db.findAccount(id).uuid : id;
        return { permission: grantsFor(key)[type].get(stored) ?? 'none', ...who };
      };
      server.on('GET', `${base}/permissions-config/${type}`, (request) => {
        const key = scope(request);
        return paginate(
          [...grantsFor(key)[type].keys()].map((id) => entry(key, id)),
          request,
        );
      });
      server.on('GET', one, (request) => entry(scope(request), request.params[param]));
      server.on('PUT', one, (request) => {
        const key = scope(request);
        const { permission } = request.body;
        if (!levels.includes(permission)) throw fail(400, `${permission} is not a valid permission`);
        const who = identify(request.params[param]);
        grantsFor(key)[type].set(who.user?.uuid ?? who.group!.slug, permission);
        return entry(key, request.params[param]);
      });
      server.on('DELETE', one, (request) => {
        const who = identify(request.params[param]);
        grantsFor(scope(request))[type].delete(who.user?.uuid ?? who.group!.slug);
        return noContent();
      });
    }
  }
  server.on('GET', '/workspaces/{workspace}/permissions/repositories/{repo_slug}', (request) => {
    const repo = db.repo(request.params).data;
    requireAdmin(repo.full_name);
    const rank = ['none', 'read', 'write', 'create-repo', 'admin'];
    const best = new Map<string, Permission>([[db.account(db.me).uuid, 'admin']]);
    const offer = (uuid: string, permission: Permission) => {
      const level = permission === 'create-repo' ? 'write' : permission;
      if (rank.indexOf(level) > rank.indexOf(best.get(uuid) ?? 'none')) best.set(uuid, level);
    };
    for (const key of [repo.full_name, projectOf(repo.full_name)]) {
      const grants = grantsFor(key);
      grants.users.forEach((permission, uuid) => offer(uuid, permission));
      grants.groups.forEach((permission, slug) => state().groups.get(slug)?.members.forEach((uuid) => offer(uuid, permission)));
    }
    return paginate(
      [...best].map(([uuid, permission]) => ({ type: 'repository_permission', permission, user: publicAccount(uuid), repository: { full_name: repo.full_name, name: repo.name } })),
      request,
    );
  });

  // Branch restrictions
  const restrictionsFor = (request: MockRequest) => list(state().restrictions, scope(request));
  const findRestriction = (request: MockRequest) => {
    const found = restrictionsFor(request).find((r) => r.id === Number(request.params.id));
    if (!found) throw fail(404, 'No such branch restriction');
    return found;
  };
  const present = (r: Restriction) => ({
    type: 'branchrestriction',
    pattern: '',
    value: null,
    ...r,
    users: (r.users ?? []).map((u) => publicAccount(u.uuid)),
    groups: (r.groups ?? []).map((g) => ({ slug: g.slug, name: state().groups.get(g.slug)?.name ?? g.slug })),
  });
  const save = (all: Restriction[], body: any, existing?: Restriction) => {
    const next: Restriction = { ...(existing ?? { id: state().nextId++ }), ...body };
    next.branch_match_kind ??= 'glob';
    if (next.branch_match_kind === 'glob') delete next.branch_type;
    else next.pattern = '';
    const info = restrictionKind(next.kind);
    if (!info.effect) throw badField('kind', 'Invalid restriction kind.');
    if (info.premium && !state().premium) throw fail(400, 'premium merge checks cannot be enabled without a premium plan');
    if (info.input === 'count' && !next.value) throw fail(400, `kind ${next.kind} requires value`);
    if (info.input !== 'count' && next.value != null) throw fail(400, `kind ${next.kind} can't accept non-null value`);
    const clash = all.find(
      (r) => r.id !== next.id && r.kind === next.kind && r.branch_match_kind === next.branch_match_kind && r.pattern === next.pattern && r.branch_type === next.branch_type,
    );
    if (clash) throw fail(409, `a branch restriction with that kind (${next.kind}) and pattern (${next.pattern}) already exists (id=${clash.id})`);
    if (existing) all[all.indexOf(existing)] = next;
    else all.push(next);
    return present(next);
  };
  server.on('GET', `${REPO}/branch-restrictions`, (request) => paginate(restrictionsFor(request).map(present), request));
  server.on('GET', `${REPO}/branch-restrictions/{id}`, (request) => present(findRestriction(request)));
  server.on('POST', `${REPO}/branch-restrictions`, (request) => created(save(restrictionsFor(request), request.body)));
  server.on('PUT', `${REPO}/branch-restrictions/{id}`, (request) => save(restrictionsFor(request), request.body, findRestriction(request)));
  server.on('DELETE', `${REPO}/branch-restrictions/{id}`, (request) => {
    const all = restrictionsFor(request);
    all.splice(all.indexOf(findRestriction(request)), 1);
    return noContent();
  });

  // Branching model and inheritance
  const overridesFor = (key: string) => state().overrides.get(key) ?? state().overrides.set(key, { branching_model: true, default_merge_strategy: true }).get(key)!;
  const stored = (map: Map<string, BranchingSettings>, key: string) => map.get(key) ?? map.set(key, state().branching()).get(key)!;
  const effective = (repoKey: string) =>
    overridesFor(repoKey).branching_model ? stored(state().projectBranching, projectOf(repoKey)) : stored(state().repoBranching, repoKey);
  /** The read-only view: only what is enabled. */
  const model = (settings: BranchingSettings) => ({
    type: 'branching_model',
    development: { name: settings.development.name, use_mainbranch: settings.development.use_mainbranch },
    ...(settings.production.enabled ? { production: { name: settings.production.name, use_mainbranch: settings.production.use_mainbranch } } : {}),
    branch_types: settings.branch_types.filter((t) => t.enabled).map(({ kind, prefix }) => ({ kind, prefix })),
  });
  const update = (current: BranchingSettings, body: Partial<BranchingSettings>, branchExists?: (name: string) => boolean): BranchingSettings => {
    const next: BranchingSettings = {
      development: { ...current.development, ...body.development },
      production: { ...current.production, ...body.production },
      branch_types: current.branch_types.map((t) => ({ ...t, ...body.branch_types?.find((b) => b.kind === t.kind) })),
    };
    for (const field of ['development', 'production'] as const) {
      const { use_mainbranch, name, enabled } = next[field];
      if (use_mainbranch && name) throw badField(`${field}.name`, `Trying to update ${field} branch to track '${name}' and main branch at the same time.`);
      if (branchExists && !use_mainbranch && enabled !== false && name && !branchExists(name)) throw badField(`${field}.name`, `Branch '${name}' does not exist.`);
    }
    const [problem] = Object.entries(branchingProblems(next));
    if (problem) throw badField(problem[0], problem[1]);
    return next;
  };
  const repoScope = (request: MockRequest) => db.repo(request.params).data.full_name;
  server.on('GET', `${REPO}/override-settings`, (request) => overridesFor(scope(request)));
  server.on('PUT', `${REPO}/override-settings`, (request) => {
    Object.assign(overridesFor(scope(request)), request.body);
    return noContent();
  });
  server.on('GET', `${REPO}/branching-model/settings`, (request) => ({ type: 'branching_model_settings', ...effective(scope(request)) }));
  server.on('PUT', `${REPO}/branching-model/settings`, (request) => {
    const key = scope(request);
    const repo = db.repo(request.params);
    const next = update(effective(key), request.body, (name) => repo.git.branches.has(name));
    state().repoBranching.set(key, next);
    // Writing a repository's own settings stops it inheriting.
    overridesFor(key).branching_model = false;
    return { type: 'branching_model_settings', ...next };
  });
  server.on('GET', `${REPO}/branching-model`, (request) => model(effective(repoScope(request))));
  server.on('GET', `${REPO}/effective-branching-model`, (request) => model(effective(repoScope(request))));
  server.on('GET', `${PROJECT}/branching-model`, (request) => model(stored(state().projectBranching, scope(request))));
  server.on('GET', `${PROJECT}/branching-model/settings`, (request) => ({ type: 'branching_model_settings', ...stored(state().projectBranching, scope(request)) }));
  server.on('PUT', `${PROJECT}/branching-model/settings`, (request) => {
    const key = scope(request);
    const next = update(stored(state().projectBranching, key), request.body);
    state().projectBranching.set(key, next);
    return { type: 'branching_model_settings', ...next };
  });

  // Default reviewers
  const reviewers = (key: string) => list(state().reviewers, key);
  const typed = (key: string, reviewer_type: string): DefaultReviewer[] => reviewers(key).map((uuid) => ({ reviewer_type, user: publicAccount(uuid) }));
  server.on('GET', `${REPO}/default-reviewers`, (request) => paginate(reviewers(repoScope(request)).map(publicAccount), request));
  server.on('GET', `${REPO}/effective-default-reviewers`, (request) => {
    const key = repoScope(request);
    return paginate([...typed(key, 'repository'), ...typed(projectOf(key), 'project')], request);
  });
  server.on('GET', `${PROJECT}/default-reviewers`, (request) => paginate(typed(scope(request), 'project'), request));
  for (const base of [REPO, PROJECT]) {
    const param = base === REPO ? 'target_username' : 'selected_user';
    server.on('PUT', `${base}/default-reviewers/{${param}}`, (request) => {
      const key = scope(request);
      const user = db.findAccount(request.params[param]);
      if (!reviewers(key).includes(user.uuid)) reviewers(key).push(user.uuid);
      return user;
    });
    server.on('DELETE', `${base}/default-reviewers/{${param}}`, (request) => {
      const key = scope(request);
      const user = db.findAccount(request.params[param]);
      state().reviewers.set(key, reviewers(key).filter((uuid) => uuid !== user.uuid));
      return noContent();
    });
  }

  // Webhooks
  server.on('GET', '/hook_events/{subject_type}', (request) => paginate(HOOK_EVENTS.filter((e) => request.params.subject_type === 'workspace' || !WORKSPACE_ONLY.includes(e.event)), request));
  const shown = ({ secret, ...hook }: StoredHook) => ({ type: 'webhook_subscription', ...hook, secret_set: !!secret });
  const checkHook = (body: any) => {
    if (!/^https?:\/\/[^\s/]+/i.test(body.url ?? '')) throw badField('url', 'Not an allowed webhook destination: unable to parse URL');
    if (!body.events?.length) throw badField('events', 'You cannot create a webhook without any events');
    if (body.events.some((e: string) => !HOOK_EVENTS.some((known) => known.event === e))) throw fail(400, 'Not a valid hook');
  };
  for (const base of [REPO, '/workspaces/{workspace}']) {
    const hooks = (request: MockRequest) => list(state().hooks, scope(request));
    const find = (request: MockRequest) => {
      const found = hooks(request).find((h) => h.uuid === request.params.uid);
      if (!found) throw fail(404, 'Resource not found');
      return found;
    };
    server.on('GET', `${base}/hooks`, (request) => paginate(hooks(request).map(shown), request));
    server.on('GET', `${base}/hooks/{uid}`, (request) => shown(find(request)));
    server.on('POST', `${base}/hooks`, (request) => {
      checkHook(request.body);
      const { description = '', url, events, active = false, secret } = request.body;
      const hook: StoredHook = { uuid: db.uuid(), description, url, events, active, secret };
      hooks(request).push(hook);
      return created(shown(hook));
    });
    server.on('PUT', `${base}/hooks/{uid}`, (request) => {
      const hook = find(request);
      checkHook(request.body);
      const { description = '', url, events, active = false, secret } = request.body;
      // An absent secret is kept; null removes it.
      Object.assign(hook, { description, url, events, active }, secret !== undefined ? { secret: secret ?? undefined } : {});
      return shown(hook);
    });
    server.on('DELETE', `${base}/hooks/{uid}`, (request) => {
      const all = hooks(request);
      all.splice(all.indexOf(find(request)), 1);
      return noContent();
    });
  }

  // Access keys, and personal SSH and GPG keys
  const checkKey = (text: string, kind: 'ssh' | 'gpg') => {
    // The app must never get this far with a private key.
    if (isPrivateKey(text ?? '')) throw badField('key', 'That is a private key.');
    if (publicKeyProblem(text ?? '', kind)) throw badField('key', kind === 'ssh' ? 'That access key is invalid.' : 'That GPG key is invalid.');
  };
  const material = (key: string) => key.split(' ').slice(0, 2).join(' ');
  for (const base of [REPO, PROJECT]) {
    const keys = (request: MockRequest) => list(state().deployKeys, scope(request));
    server.on('GET', `${base}/deploy-keys`, (request) => paginate(keys(request), request));
    server.on('POST', `${base}/deploy-keys`, (request) => {
      const { key, label } = request.body;
      checkKey(key, 'ssh');
      if (keys(request).some((k) => material(k.key) === material(key))) throw badField('key', 'Someone has already added that access key to this repository.');
      const item: AccessKey = { id: state().nextId++, key: material(key), label, comment: key.split(' ').slice(2).join(' '), created_on: new Date().toISOString(), last_used: null };
      keys(request).push(item);
      return item;
    });
    server.on('DELETE', `${base}/deploy-keys/{key_id}`, (request) => {
      const all = keys(request);
      const index = all.findIndex((k) => k.id === Number(request.params.key_id));
      if (index < 0) throw fail(404, 'Resource not found');
      all.splice(index, 1);
      return noContent();
    });
  }

  /** Only the signed-in user's keys can be managed. */
  const own = <T>(map: Map<string, T[]>, request: MockRequest) => {
    const user = db.findAccount(request.params.selected_user);
    if (user.uuid !== db.account(db.me).uuid) throw fail(403, "You can't manage another user's keys.");
    return list(map, user.uuid);
  };
  const SSH = '/users/{selected_user}/ssh-keys';
  const findSsh = (request: MockRequest) => {
    const found = own(state().sshKeys, request).find((k) => k.uuid === request.params.key_id);
    if (!found) throw fail(404, 'Resource not found');
    return found;
  };
  server.on('GET', SSH, (request) => paginate(own(state().sshKeys, request), request));
  server.on('GET', `${SSH}/{key_id}`, findSsh);
  server.on('POST', SSH, (request) => {
    const { key, label } = request.body;
    const keys = own(state().sshKeys, request);
    checkKey(key, 'ssh');
    if (keys.some((k) => material(k.key) === material(key))) {
      throw badField('key', 'SSH keys must be unique and deleted keys may take up to 30 days to be removed. Please use a unique SSH key.');
    }
    const item = sshKey(db.uuid(), label, material(key), new Date().toISOString(), null);
    keys.push(item);
    return created(item);
  });
  server.on('PUT', `${SSH}/{key_id}`, (request) => Object.assign(findSsh(request), { label: request.body.label, comment: '' }));
  server.on('DELETE', `${SSH}/{key_id}`, (request) => {
    const keys = own(state().sshKeys, request);
    keys.splice(keys.indexOf(findSsh(request)), 1);
    return noContent();
  });

  const GPG = '/users/{selected_user}/gpg-keys';
  server.on('GET', GPG, (request) => paginate(own(state().gpgKeys, request), request));
  server.on('POST', GPG, (request) => {
    const { key, name } = request.body;
    const keys = own(state().gpgKeys, request);
    checkKey(key, 'gpg');
    const digest = sshFingerprint(mockSshKey(state().nextId++)).slice(7, 47);
    const fingerprint = [...digest].map((c) => (c.charCodeAt(0) % 16).toString(16)).join('');
    const item: GpgKey = { fingerprint, key_id: fingerprint.slice(-16), name, added_on: new Date().toISOString(), last_used: null, expires_on: null };
    keys.push(item);
    return created(item);
  });
  server.on('DELETE', `${GPG}/{fingerprint}`, (request) => {
    const keys = own(state().gpgKeys, request);
    const index = keys.findIndex((k) => k.fingerprint === request.params.fingerprint);
    if (index < 0) throw fail(404, 'Resource not found');
    keys.splice(index, 1);
    return noContent();
  });
}

const WORKSPACE_ONLY = ['project:updated', 'repo:created', 'repo:deleted', 'repo:imported', 'repo:transfer'];

const events = (category: string, items: [event: string, label: string, description: string][]): HookEvent[] =>
  items.map(([event, label, description]) => ({ event, label, category, description }));

/** As /hook_events returns them, issue tracker leftovers included. */
const HOOK_EVENTS: HookEvent[] = [
  ...events('Repository', [
    ['repo:push', 'Push', 'Whenever a repository push occurs'],
    ['repo:fork', 'Fork', 'Whenever a repository fork occurs'],
    ['repo:updated', 'Updated', 'When a repository is updated'],
    ['repo:commit_comment_created', 'Commit comment created', 'Whenever a user comments on a commit'],
    ['repo:commit_status_created', 'Build status created', 'Whenever a build status is created'],
    ['repo:commit_status_updated', 'Build status updated', 'Whenever a build status is updated'],
    ['repo:created', 'Created', 'When a new repository is created'],
    ['repo:deleted', 'Delete', 'Whenever a repository delete occurs'],
    ['repo:imported', 'Import', 'Whenever a repository import occurs'],
    ['repo:transfer', 'Transfer accepted', 'Whenever a repository transfer is accepted'],
  ]),
  ...events('Pull Request', [
    ['pullrequest:created', 'Created', 'When a new pull request is created'],
    ['pullrequest:push', 'Pushed', 'When a pull request is pushed'],
    ['pullrequest:updated', 'Updated', 'When an existing pull request is updated'],
    ['pullrequest:approved', 'Approved', 'When someone has approved a pull request'],
    ['pullrequest:unapproved', 'Approval removed', 'When a user unapproved a pull request'],
    ['pullrequest:changes_request_created', 'Changes Request created', 'When a user sets Request Changes status on the pull request'],
    ['pullrequest:changes_request_removed', 'Changes Request removed', 'When a user removes Request Changes status from the pull request'],
    ['pullrequest:fulfilled', 'Merged', 'When a pull request is merged'],
    ['pullrequest:rejected', 'Declined', 'When a pull request is declined'],
    ['pullrequest:comment_created', 'Comment created', 'When a user comments on a pull request'],
    ['pullrequest:comment_updated', 'Comment updated', 'When a user updates a comment on a pull request'],
    ['pullrequest:comment_deleted', 'Comment deleted', 'When a user deletes a comment on a pull request'],
    ['pullrequest:comment_resolved', 'Comment resolved', 'When a user resolves a comment on a pull request'],
    ['pullrequest:comment_reopened', 'Comment reopened', 'When a user reopens a comment on a pull request'],
  ]),
  ...events('Issue', [
    ['issue:created', 'Created', 'When a new issue is created'],
    ['issue:updated', 'Updated', 'When an existing issue is updated'],
    ['issue:comment_created', 'Comment created', 'When a new issue comment is created'],
  ]),
  ...events('Pipeline', [['pipeline:span_created', 'Pipeline span created', 'When a new pipeline span is created']]),
  ...events('Project', [['project:updated', 'Project updated', 'Fired whenever any field on the project model is updated']]),
];
