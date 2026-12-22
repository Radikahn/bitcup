import type { Account, Comment, MergeStrategy, Participant, PullRequest, PullRequestState } from '@/api/models';
import type { ActivityEntry, FileConflict, MergeCheck, PullRequestUpdate } from '@/features/pull-requests/types';
import type { MockDb, MockRepo } from './db';
import type { FileChange, MockCommit } from './git';
import { seedPullRequests } from './pull-requests-seed';
import { comment, createState, headsOf, now, task, updateEvent, type MockPullRequest } from './pull-requests-state';
import { created, fail, MockResponse, noContent, paginate, text, type MockRequest, type MockServer } from './server';

const API = 'https://api.bitbucket.org/2.0';
const WEB = 'https://bitbucket.org';
/** How long a queued demo pull request waits before it lands. */
export const QUEUE_WAIT_MS = 25_000;

/** Pull requests, comments, tasks, merges, merge queues and build statuses. */
export function registerPullRequests(server: MockServer, db: MockDb) {
  const state = createState(db);
  seedPullRequests(db, state);

  const REPO = '/repositories/{workspace}/{repo_slug}';
  const PR = `${REPO}/pullrequests/{pull_request_id}`;
  /** Shared endpoints whose owner is another feature: only fill in what's missing. */
  const fallback: MockServer['on'] = (method, template, handler) => {
    const shape = (t: string) => t.replace(/\{[^}]+\}/g, '{}');
    if (!server.routes.some((r) => r.method === method && shape(r.template) === shape(template))) server.on(method, template, handler);
    return server;
  };

  const me = () => db.account(db.me);
  const usernameOf = (user: { uuid?: string; account_id?: string }) => {
    const found = [...db.accounts].find(([, a]) => a.uuid === user.uuid || (user.account_id && a.account_id === user.account_id));
    if (!found) throw fail(400, 'reviewers: Malformed reviewers list', { reviewers: ['Malformed reviewers list'] });
    return found[0];
  };

  function find({ params }: MockRequest): MockPullRequest {
    landQueued();
    const pr = state.in(db.repo(params)).find((p) => String(p.id) === params.pull_request_id);
    if (!pr) throw new MockResponse(404, 'Not Found');
    return pr;
  }
  const touch = (pr: MockPullRequest) => void (pr.updatedOn = now());

  function toJson(pr: MockPullRequest): PullRequest & { closed_on?: string | null } {
    const { full_name, name, uuid, links } = pr.repo.data;
    const repository = { type: 'repository', full_name, name, uuid, links } as PullRequest['source']['repository'];
    const heads = headsOf(pr);
    const self = `${API}/repositories/${full_name}/pullrequests/${pr.id}`;
    const participants: Participant[] = [...new Set([...pr.reviewers, ...pr.verdicts.keys()])].map((username) => {
      const verdict = pr.verdicts.get(username);
      return {
        type: 'participant',
        user: db.account(username),
        role: pr.reviewers.includes(username) ? 'REVIEWER' : 'PARTICIPANT',
        approved: verdict?.state === 'approved',
        state: verdict?.state ?? null,
        participated_on: verdict?.on ?? null,
      };
    });
    return {
      type: 'pullrequest',
      id: pr.id,
      title: pr.title,
      description: pr.description,
      summary: { raw: pr.description, markup: 'markdown' },
      state: pr.state,
      draft: pr.draft,
      queued: !!pr.queue,
      author: db.account(pr.author),
      source: { branch: { name: pr.source }, commit: heads.source ? { hash: heads.source.slice(0, 12) } : null, repository },
      destination: {
        branch: { name: pr.destination, merge_strategies: strategiesFor(pr), default_merge_strategy: 'merge_commit' },
        commit: { hash: heads.destination.slice(0, 12) },
        repository,
      },
      merge_commit: pr.mergeCommit ? { hash: pr.mergeCommit.slice(0, 12) } : null,
      comment_count: pr.comments.filter((c) => !c.deleted).length,
      task_count: pr.tasks.filter((t) => t.state === 'UNRESOLVED').length,
      close_source_branch: pr.closeSourceBranch,
      closed_by: pr.closedBy ? db.account(pr.closedBy) : null,
      closed_on: pr.closedOn ?? null,
      reason: pr.reason ?? '',
      created_on: pr.createdOn,
      updated_on: pr.updatedOn,
      reviewers: pr.reviewers.map((r) => db.account(r)),
      participants,
      links: {
        self: { href: self },
        html: { href: `${WEB}/${full_name}/pull-requests/${pr.id}` },
        diff: { href: `${self}/diff` },
        diffstat: { href: `${self}/diffstat` },
      },
    };
  }
  const strategiesFor = (pr: MockPullRequest): MergeStrategy[] => db.toBranch(pr.repo, pr.destination).merge_strategies ?? ['merge_commit'];

  /** Lists leave out reviewers, participants and merge strategies unless `fields` asks for them. */
  function list(prs: MockPullRequest[], request: MockRequest) {
    const states = request.queryAll('state');
    const wanted = states.length ? states : ['OPEN'];
    const page = paginate(prs.filter((p) => wanted.includes(p.state)).map(toJson), request, { sort: '-updated_on' });
    const fields = request.query.fields ?? '';
    return {
      ...page,
      values: page.values.map(({ reviewers, participants, ...pr }) => ({
        ...pr,
        ...(fields.includes('reviewers') ? { reviewers } : {}),
        ...(fields.includes('participants') ? { participants } : {}),
      })),
    };
  }

  server.on('GET', '/workspaces/{workspace}/pullrequests/{selected_user}', (request) => {
    landQueued();
    const { slug } = db.workspace(request.params.workspace);
    const author = usernameOf(db.findAccount(request.params.selected_user));
    const prs = [...state.byRepo].filter(([name]) => name.startsWith(`${slug}/`)).flatMap(([, p]) => p);
    return list(prs.filter((p) => p.author === author), request);
  });
  server.on('GET', `${REPO}/pullrequests`, (request) => {
    landQueued();
    return list(state.in(db.repo(request.params)), request);
  });

  const invalid = (field: string, message: string) => fail(400, `${field}: ${message}`, { [field]: [message] });
  function reviewersFrom(body: any, author: string): string[] {
    const usernames = (body.reviewers as Account[]).map(usernameOf);
    if (usernames.includes(author)) throw invalid('reviewers', `${db.account(author).display_name} is the author and cannot be included as a reviewer.`);
    return [...new Set(usernames)];
  }
  function branchFrom(repo: MockRepo, field: 'source' | 'destination', name: string): string {
    if (!repo.git.branches.has(name)) throw invalid(field, `branch not found: ${name}`);
    return name;
  }

  server.on('POST', `${REPO}/pullrequests`, ({ params, body }) => {
    const repo = db.repo(params);
    if (typeof body?.title !== 'string') throw invalid('title', 'This field is required.');
    const source = branchFrom(repo, 'source', body.source?.branch?.name);
    const destination = branchFrom(repo, 'destination', body.destination?.branch?.name ?? repo.data.mainbranch?.name ?? 'main');
    if (source === destination) throw fail(400, 'Source and destination must be different');
    if (!repo.git.log(source, destination).length) throw fail(400, 'There are no changes to be pulled');
    const fields = {
      title: body.title as string,
      description: (body.description as string) ?? '',
      draft: !!body.draft,
      closeSourceBranch: !!body.close_source_branch,
      reviewers: body.reviewers ? reviewersFrom(body, db.me) : [],
    };
    // The real API doesn't reject a duplicate: it silently overwrites the open pull request.
    const existing = state.in(repo).find((p) => p.state === 'OPEN' && p.source === source && p.destination === destination);
    if (existing) {
      touch(Object.assign(existing, fields));
      return created(toJson(existing));
    }
    return created(toJson(state.add(repo, { ...fields, author: db.me, source, destination })));
  });

  server.on('GET', PR, (request) => toJson(find(request)));
  server.on('PUT', PR, (request) => {
    const pr = find(request);
    const { body } = request;
    if (pr.state !== 'OPEN') throw fail(400, 'Can only update an open pull request.');
    const changes: NonNullable<PullRequestUpdate['changes']> = {};
    if (body.reviewers) {
      const next = reviewersFrom(body, pr.author);
      const added = next.filter((r) => !pr.reviewers.includes(r)).map((r) => db.account(r));
      const removed = pr.reviewers.filter((r) => !next.includes(r)).map((r) => db.account(r));
      if (added.length || removed.length) changes.reviewers = { added, removed };
      pr.reviewers = next;
    }
    if (body.destination?.branch?.name) pr.destination = branchFrom(pr.repo, 'destination', body.destination.branch.name);
    for (const field of ['title', 'description', 'draft'] as const) {
      if (body[field] !== undefined && body[field] !== pr[field]) {
        Object.assign(changes, { [field]: { old: pr[field], new: body[field] } });
        Object.assign(pr, { [field]: body[field] });
      }
    }
    if (body.close_source_branch !== undefined) pr.closeSourceBranch = body.close_source_branch;
    touch(pr);
    pr.events.push({ update: updateEvent(db, pr, db.me, now(), changes) });
    return toJson(pr);
  });

  // Reviews
  const setVerdict = (pr: MockPullRequest, verdict: Participant['state']) => {
    const isMine = (e: ActivityEntry) => (e.approval ?? e.changes_requested)?.user?.uuid === me().uuid;
    pr.events = pr.events.filter((e) => !isMine(e));
    if (!verdict) {
      pr.verdicts.set(db.me, { state: null, on: now() });
      return noContent();
    }
    pr.verdicts.set(db.me, { state: verdict, on: now() });
    pr.events.push({ [verdict === 'approved' ? 'approval' : 'changes_requested']: { date: now(), user: me() } });
    return toJson(pr).participants!.find((p) => p.user.uuid === me().uuid);
  };
  server.on('POST', `${PR}/approve`, (r) => setVerdict(find(r), 'approved'));
  server.on('POST', `${PR}/request-changes`, (r) => setVerdict(find(r), 'changes_requested'));
  server.on('DELETE', `${PR}/approve`, (r) => {
    const pr = find(r);
    if (pr.verdicts.get(db.me)?.state !== 'approved') throw fail(404, "You haven't approved this pull request.");
    return setVerdict(pr, null);
  });
  server.on('DELETE', `${PR}/request-changes`, (r) => {
    const pr = find(r);
    if (pr.verdicts.get(db.me)?.state !== 'changes_requested') throw fail(404, "You haven't set 'Request changes' status on this pull request.");
    return setVerdict(pr, null);
  });

  // Comments
  const findComment = (request: MockRequest) => {
    const pr = find(request);
    const found = pr.comments.find((c) => String(c.id) === request.params.comment_id);
    if (!found) throw fail(404, 'Comment not found');
    return { pr, found };
  };
  const mustBeMine = (c: Comment) => {
    if (c.user?.uuid !== me().uuid) throw fail(403, 'You do not have permission to change this comment.');
  };
  server.on('GET', `${PR}/comments`, (r) => paginate(find(r).comments, r, { sort: 'created_on' }));
  server.on('POST', `${PR}/comments`, (request) => {
    const pr = find(request);
    const { content, inline, parent } = request.body;
    const root = parent && pr.comments.find((c) => c.id === parent.id);
    if (parent && !root) throw invalid('parent', 'Comment not found');
    const at = root ? root.inline : inline && { path: inline.path, from: inline.from ?? null, to: inline.to ?? null, start_from: null, start_to: null };
    const added = comment(state, me(), content.raw, { ...(at ? { inline: at } : {}), ...(parent ? { parent: { id: parent.id } } : {}) });
    pr.comments.push(added);
    if (!pr.verdicts.has(db.me)) pr.verdicts.set(db.me, { state: null, on: now() });
    touch(pr);
    return created(added);
  });
  server.on('GET', `${PR}/comments/{comment_id}`, (r) => findComment(r).found);
  server.on('PUT', `${PR}/comments/{comment_id}`, (r) => {
    const { found } = findComment(r);
    mustBeMine(found);
    found.content = { raw: r.body.content.raw, markup: 'markdown' };
    found.updated_on = now();
    return found;
  });
  server.on('DELETE', `${PR}/comments/{comment_id}`, (r) => {
    const { found } = findComment(r);
    mustBeMine(found);
    // Deleted comments keep their place, emptied, so replies still have a parent.
    Object.assign(found, { deleted: true, content: { raw: '', markup: 'markdown' }, updated_on: now() });
    return noContent();
  });
  server.on('POST', `${PR}/comments/{comment_id}/resolve`, (r) => {
    const { found } = findComment(r);
    if (found.parent) throw fail(403, 'Comment is not a top-level comment');
    if (found.resolution) throw fail(409, 'Comment has already been resolved.');
    return (found.resolution = { user: me(), created_on: now() });
  });
  server.on('DELETE', `${PR}/comments/{comment_id}/resolve`, (r) => {
    delete findComment(r).found.resolution;
    return noContent();
  });

  // Tasks
  const findTask = (request: MockRequest) => {
    const pr = find(request);
    const found = pr.tasks.find((t) => String(t.id) === request.params.task_id);
    if (!found) throw fail(404, 'Task not found');
    return { pr, found };
  };
  server.on('GET', `${PR}/tasks`, (r) => paginate(find(r).tasks, r, { sort: 'created_on' }));
  server.on('POST', `${PR}/tasks`, (r) => {
    const pr = find(r);
    if (!r.body.content?.raw?.trim()) throw invalid('content', 'This field is required.');
    const added = task(state, me(), r.body.content.raw, now(), r.body.comment ? { comment: { id: r.body.comment.id } } : {});
    pr.tasks.push(added);
    touch(pr);
    return created(added);
  });
  server.on('GET', `${PR}/tasks/{task_id}`, (r) => findTask(r).found);
  server.on('PUT', `${PR}/tasks/{task_id}`, (r) => {
    const { found } = findTask(r);
    if (r.body.content) found.content = { raw: r.body.content.raw, markup: 'markdown' };
    if (r.body.state && r.body.state !== found.state) {
      const resolved = r.body.state === 'RESOLVED';
      Object.assign(found, { state: r.body.state, resolved_on: resolved ? now() : null, resolved_by: resolved ? me() : null });
    }
    found.updated_on = now();
    return found;
  });
  server.on('DELETE', `${PR}/tasks/{task_id}`, (r) => {
    const { pr, found } = findTask(r);
    pr.tasks = pr.tasks.filter((t) => t !== found);
    return noContent();
  });

  server.on('GET', `${PR}/activity`, (r) => {
    const pr = find(r);
    const comments: ActivityEntry[] = pr.comments.filter((c) => !c.deleted).map((c) => ({ comment: c.inline ? { ...c, inline: {} as Comment['inline'] } : c }));
    const dateOf = (e: ActivityEntry) => Date.parse(e.comment?.created_on ?? (e.update ?? e.approval ?? e.changes_requested)!.date);
    // Newest first; same-millisecond entries keep the order they happened in.
    return paginate([...pr.events, ...comments].map((entry, i) => ({ entry, i })).sort((a, b) => dateOf(b.entry) - dateOf(a.entry) || b.i - a.i).map((e) => e.entry), r);
  });

  // Code
  const changesOf = (pr: MockPullRequest) => pr.repo.git.branchDiff(headsOf(pr).source, headsOf(pr).destination);
  const toDiff = (files: FileChange[], r: MockRequest) => {
    const paths = r.queryAll('path');
    return text(files.filter((f) => !paths.length || paths.includes(f.path)).map((f) => f.patch).join(''));
  };
  const toDiffStat = (f: FileChange) => ({
    type: 'diffstat',
    status: f.status,
    lines_added: f.added,
    lines_removed: f.removed,
    old: f.status === 'added' ? null : { type: 'commit_file', path: f.oldPath },
    new: f.status === 'removed' ? null : { type: 'commit_file', path: f.path },
  });
  const between = (repo: MockRepo, spec: string) => {
    const [source, destination] = spec.split('..');
    db.commitAt(repo, source);
    if (destination) db.commitAt(repo, destination);
    return destination ? repo.git.branchDiff(source, destination) : repo.git.commitDiff(source);
  };
  server.on('GET', `${PR}/diff`, (r) => toDiff(changesOf(find(r)), r));
  server.on('GET', `${PR}/diffstat`, (r) => paginate(changesOf(find(r)).map(toDiffStat), r, { pagelen: 100 }));
  server.on('GET', `${PR}/conflicts`, (r) => paginate(conflictsOf(find(r)), r, { pagelen: 100 }));
  server.on('GET', `${PR}/commits`, (r) => {
    const pr = find(r);
    const { source, destination } = headsOf(pr);
    return paginate(pr.repo.git.log(source, destination).map((c) => db.toCommit(pr.repo, c)), r);
  });
  const statusesFor = (hash: string) => state.statuses.get(hash) ?? [];
  server.on('GET', `${PR}/statuses`, (r) => paginate(statusesFor(headsOf(find(r)).source), r));
  fallback('GET', `${REPO}/commit/{commit}/statuses`, (r) => paginate(statusesFor(db.commitAt(db.repo(r.params), r.params.commit).hash), r));
  fallback('GET', `${REPO}/diff/{spec}`, (r) => toDiff(between(db.repo(r.params), r.params.spec), r));
  fallback('GET', `${REPO}/diffstat/{spec}`, (r) => paginate(between(db.repo(r.params), r.params.spec).map(toDiffStat), r, { pagelen: 100 }));
  fallback('GET', `${REPO}/commits`, (r) => {
    const repo = db.repo(r.params);
    const include = r.query.include ?? repo.data.mainbranch?.name ?? 'main';
    db.commitAt(repo, include);
    return paginate(repo.git.log(include, r.query.exclude).map((c) => db.toCommit(repo, c)), r);
  });
  fallback('GET', `${REPO}/refs/branches`, (r) => {
    const repo = db.repo(r.params);
    return paginate([...repo.git.branches.keys()].map((name) => db.toBranch(repo, name)), r);
  });
  fallback('GET', `${REPO}/effective-default-reviewers`, (r) =>
    paginate(
      (state.defaultReviewers.get(db.repo(r.params).data.full_name) ?? []).map((u) => ({ type: 'default_reviewer_and_type', reviewer_type: 'repository', user: db.account(u) })),
      r,
    ),
  );
  fallback('GET', '/workspaces/{workspace}/members', (r) => {
    const workspace = db.workspace(r.params.workspace);
    const people = workspace.slug === 'northwind' ? [...db.accounts.values()].filter((a) => a.type === 'user') : [me()];
    return paginate(people.map((user) => ({ type: 'workspace_membership', user, workspace })), r, { pagelen: 50 });
  });

  // Merging
  function conflictsOf(pr: MockPullRequest): (FileConflict & { path: string })[] {
    if (pr.state !== 'OPEN') return [];
    const { git } = pr.repo;
    const { source, destination } = headsOf(pr);
    const theirs = git.branchDiff(destination, source);
    const [ours, tree] = [git.branchDiff(source, destination), git.resolve(destination)!.tree];
    return ours
      .filter((f) => theirs.some((t) => t.path === f.path) && git.resolve(source)!.tree[f.path] !== tree[f.path])
      .map((f) => {
        const other = theirs.find((t) => t.path === f.path)!;
        const scenario = f.status === 'removed' ? 'delete_modify' : other.status === 'removed' ? 'modify_delete' : 'content';
        return { type: 'file_conflict', path: f.path, scenario, message: 'File modified in both source and destination' };
      });
  }

  function checksFor(pr: MockPullRequest): MergeCheck[] {
    const check = (failed: boolean, required = true) => ({ status: failed ? ('FAILED' as const) : ('PASSED' as const), required, blocking: failed && required });
    const shown = pr.draft && pr.state === 'OPEN' ? 'DRAFT' : pr.state;
    const checks: MergeCheck[] = [{ type: 'pullrequest_state_check', ...check(shown !== 'OPEN' || !!pr.queue), state: shown }];
    const queue = state.queues.get(pr.repo.data.full_name);
    if (queue && (pr.queue || shown === 'OPEN')) {
      checks.push({ type: 'merge_queue_check', ...check(queue.state !== 'ACTIVE'), queued: !!pr.queue, merge_queue: queue });
    }
    // Like the real API, nothing else is evaluated once the state rules a merge out.
    if (shown !== 'OPEN' || pr.queue) return checks;
    const conflicted = conflictsOf(pr).length > 0;
    checks.push({ type: 'current_user_permission_check', ...check(false) }, { type: 'git_mergeability_check', ...check(conflicted), reason: conflicted ? 'conflicts' : 'clean' });

    const rules = state.rules.get(pr.repo.data.full_name);
    if (!rules) return checks;
    const verdicts = [...pr.verdicts.values()].map((v) => v.state);
    const standard = (kind: string, failed: boolean, requirement: Record<string, unknown>, observed: Record<string, unknown>) =>
      checks.push({ type: 'standard_merge_check', ...check(failed, rules.enforced), check: { kind }, requirement, observed });
    if (rules.approvals) {
      const count = verdicts.filter((v) => v === 'approved').length;
      standard('minimum_approvals', count < rules.approvals, { minimum_approvals: rules.approvals }, { approval_count: count });
    }
    if (rules.noChangesRequested) {
      const requested = verdicts.includes('changes_requested');
      standard('no_changes_requested', requested, { changes_requested_allowed: false }, { changes_requested: requested });
    }
    if (rules.noFailedBuilds) {
      const failed = statusesFor(headsOf(pr).source).filter((s) => s.state === 'FAILED').length;
      standard('failed_builds', failed > 0, { failed_builds_allowed: false }, { failed_build_count: failed });
    }
    if (rules.tasksResolved) {
      const open = pr.tasks.filter((t) => t.state === 'UNRESOLVED').length;
      standard('resolved_tasks', open > 0, { unresolved_tasks_allowed: false }, { unresolved_task_count: open });
    }
    return checks;
  }
  server.on('GET', `${PR}/mergeability/checks`, (r) => {
    const values = checksFor(find(r));
    return { size: values.length, values };
  });

  function merge(pr: MockPullRequest, strategy: MergeStrategy, message: string | undefined) {
    const { git } = pr.repo;
    const heads = headsOf(pr);
    const base = git.mergeBase(heads.source, heads.destination);
    const upToDate = base?.hash === heads.destination;
    if (strategy.endsWith('fast_forward') && strategy !== 'rebase_fast_forward' && !upToDate) {
      throw fail(400, 'Unable to fast forward due to changes in the destination branch.');
    }
    const changesBetween = (from: MockCommit | undefined, to: MockCommit) =>
      Object.fromEntries(git.diffTrees(from?.tree ?? {}, to.tree).map((f) => [f.path, to.tree[f.path] ?? null]));
    const head = git.resolve(heads.source)!;
    const text = message || `Merged in ${pr.source} (pull request #${pr.id})\n\n${pr.title}\n`;
    const meta = { message: text, author: db.me, date: now() };
    if (strategy === 'fast_forward') git.branches.set(pr.destination, heads.source);
    else if (strategy === 'rebase_fast_forward') {
      for (const c of git.log(heads.source, heads.destination).reverse()) {
        git.commit(pr.destination, changesBetween(git.resolve(c.parents[0] ?? ''), c), { message: c.message, author: c.author, date: now() });
      }
    } else {
      git.commit(pr.destination, changesBetween(base, head), { ...meta, mergeParent: strategy.startsWith('squash') ? undefined : heads.source });
    }
    pr.frozen = heads;
    pr.mergeCommit = git.branches.get(pr.destination);
    close(pr, 'MERGED');
    if (pr.closeSourceBranch) git.branches.delete(pr.source);
    pr.repo.data.updated_on = now();
  }
  function close(pr: MockPullRequest, to: PullRequestState) {
    pr.frozen ??= headsOf(pr);
    pr.state = to;
    pr.queue = undefined;
    pr.closedBy = db.me;
    pr.closedOn = now();
    touch(pr);
    pr.events.push({ update: updateEvent(db, pr, db.me, now(), { status: { old: 'open', new: to === 'MERGED' ? 'fulfilled' : 'rejected' } }) });
  }

  /** Merges whatever has waited long enough. Runs before reads, so nothing needs a timer. */
  function landQueued() {
    for (const pr of [...state.byRepo.values()].flat()) {
      if (!pr.queue || Date.now() - pr.queue.since < QUEUE_WAIT_MS) continue;
      try {
        merge(pr, pr.queue.strategy, pr.queue.message);
      } catch {
        const known = state.mergeTasks.get(pr.queue.task);
        if (known) known.error = 'The pull request left the merge queue because it could not be merged.';
        pr.queue = undefined;
      }
    }
  }

  const taskUrl = (pr: MockPullRequest, id: string) => `${API}/repositories/${pr.repo.data.full_name}/pullrequests/${pr.id}/merge/task-status/${id}`;
  server.on('POST', `${PR}/merge`, (r) => {
    const pr = find(r);
    const body = (r.body ?? {}) as { merge_strategy?: MergeStrategy; message?: string; close_source_branch?: boolean };
    if (pr.queue) return new MockResponse(202, 'null', { location: taskUrl(pr, pr.queue.task) });
    if (pr.state !== 'OPEN') throw invalid('newstatus', 'This pull request is already closed.');
    if (pr.draft) throw invalid('newstatus', 'Cannot merge a draft pull request.');
    if (conflictsOf(pr).length) throw fail(400, "You can't merge until you resolve all merge conflicts.");
    const blocking = checksFor(pr).filter((c) => c.blocking).length;
    if (blocking) throw fail(400, `${blocking} failed merge check${blocking === 1 ? '' : 's'}`);
    if (body.close_source_branch !== undefined) pr.closeSourceBranch = body.close_source_branch;
    const strategy = body.merge_strategy ?? 'merge_commit';
    if (!strategiesFor(pr).includes(strategy)) throw invalid('merge_strategy', `Select a valid choice. ${strategy} is not one of the available choices.`);

    const queued = state.queues.get(pr.repo.data.full_name)?.state === 'ACTIVE';
    if (queued || r.query.async === 'true') {
      const id = db.uuid().slice(1, -1);
      state.mergeTasks.set(id, { pr });
      if (queued) pr.queue = { since: Date.now(), strategy, message: body.message, task: id };
      else merge(pr, strategy, body.message);
      return new MockResponse(202, 'null', { location: taskUrl(pr, id) });
    }
    merge(pr, strategy, body.message);
    return toJson(pr);
  });
  server.on('GET', `${PR}/merge/task-status/{task_id}`, (r) => {
    const pr = find(r);
    const known = state.mergeTasks.get(r.params.task_id);
    if (known?.error) throw fail(400, known.error);
    if (known && pr.state === 'MERGED') return { task_status: 'SUCCESS', merge_result: toJson(pr) };
    // Unknown and expired tasks are reported as pending too.
    return { task_status: 'PENDING', ...(pr.queue ? { queued_pullrequest: queueEntry(pr) } : {}) };
  });

  server.on('POST', `${PR}/decline`, (r) => {
    const pr = find(r);
    if (pr.state !== 'OPEN') throw invalid('newstatus', 'This pull request is already closed.');
    pr.reason = r.body?.message ?? '';
    close(pr, 'DECLINED');
    return toJson(pr);
  });

  // Merge queues
  const QUEUES = `${REPO}/merge-queues`;
  const queueOf = (r: MockRequest) => state.queues.get(db.repo(r.params).data.full_name);
  const inQueue = (repo: MockRepo) => state.in(repo).filter((p) => p.queue).sort((a, b) => a.queue!.since - b.queue!.since);
  const queueEntry = (pr: MockPullRequest) => {
    const rank = inQueue(pr.repo).indexOf(pr) + 1;
    return {
      type: 'queued_pullrequest',
      status: rank === 1 ? 'PROCESSING' : 'QUEUED',
      rank,
      queued_on: new Date(pr.queue!.since).toISOString(),
      last_activity_on: new Date(pr.queue!.since).toISOString(),
    };
  };
  const findQueued = (r: MockRequest) => {
    landQueued();
    const queue = queueOf(r);
    const pr = inQueue(db.repo(r.params)).find((p) => String(p.id) === r.params.pullrequest_id);
    if (queue?.uuid !== r.params.merge_queue_uuid || !pr) throw fail(404, 'Pull request is not in the merge queue');
    return pr;
  };
  server.on('GET', QUEUES, (r) => paginate([queueOf(r)].filter(Boolean), r));
  server.on('GET', `${QUEUES}/{merge_queue_uuid}/queue`, (r) => (landQueued(), paginate(inQueue(db.repo(r.params)).map(queueEntry), r)));
  server.on('GET', `${QUEUES}/{merge_queue_uuid}/queue/{pullrequest_id}`, (r) => queueEntry(findQueued(r)));
  server.on('DELETE', `${QUEUES}/{merge_queue_uuid}/queue/{pullrequest_id}`, (r) => {
    const pr = findQueued(r);
    const known = state.mergeTasks.get(pr.queue!.task);
    if (known) known.error = 'The pull request was removed from the merge queue.';
    pr.queue = undefined;
    touch(pr);
    return new MockResponse(202, '');
  });
}
