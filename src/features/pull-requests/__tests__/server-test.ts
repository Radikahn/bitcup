import type { BitbucketClient, Transport } from '@/api/client';
import type { Account, Comment, PullRequest } from '@/api/models';
import { clientWith, mockClient } from '@/test-utils';
import { createPullRequest, DuplicatePullRequest, updatePullRequest } from '../draft';
import { mergePullRequest } from '../merge';
import { LIST_FIELDS } from '../queries';
import { coverage, fetchPullRequestsToReview, mapLimited } from '../to-review';
import type { FileConflict, MergeCheck, Task } from '../types';

const web = { workspace: 'northwind', repo: 'storefront-web' };
const WEB = '/repositories/northwind/storefront-web';
const byTitle = async (client: BitbucketClient, title: string, repo = 'storefront-web') =>
  (await client.getAll<PullRequest>(`/repositories/northwind/${repo}/pullrequests`)).find((p) => p.title.startsWith(title))!;
const squash = { strategy: 'squash', closeSourceBranch: false } as const;
const fast = { delays: [0, 0, 0, 0] };

test('finds what is waiting for the reader across repositories', async () => {
  const { client, db } = mockClient();
  const me = db.account('sam').uuid;
  const queue = await fetchPullRequestsToReview(client, 'northwind', me);
  expect(queue.pullRequests.map((p) => p.title)).toEqual(['Require idempotency keys on charges', 'Apply discounts when totalling the cart']);
  expect(coverage(queue)).toBe('Covers all 3 repositories in this workspace.');
  const { id } = queue.pullRequests[0];
  await client.post(`/repositories/northwind/payments-api/pullrequests/${id}/approve`);
  expect((await fetchPullRequestsToReview(client, 'northwind', me)).pullRequests).toHaveLength(1);
});

test('one unreadable repository does not hide the others', async () => {
  const { server, db } = mockClient();
  const real = server.transport();
  const transport: Transport = (url, init) =>
    url.includes('/infrastructure/') ? Promise.resolve({ status: 403, headers: { get: () => null }, text: async () => '' }) : real(url, init);
  const queue = await fetchPullRequestsToReview(clientWith(transport), 'northwind', db.account('sam').uuid);
  expect(queue.pullRequests).toHaveLength(2);
  expect(coverage(queue)).toBe("Covers 2 recently updated repositories. 1 repository couldn't be checked.");
});

test('work is limited to a few requests at a time', async () => {
  let running = 0;
  let most = 0;
  const doubled = await mapLimited([1, 2, 3, 4, 5], 2, async (n) => {
    most = Math.max(most, ++running);
    await new Promise((r) => setTimeout(r, 1));
    running--;
    return n * 2;
  });
  expect(doubled).toEqual([2, 4, 6, 8, 10]);
  expect(most).toBe(2);
});

test('lists omit reviewers unless asked, like the real API', async () => {
  const { client } = mockClient();
  const [plain] = await client.getAll<PullRequest>(`${WEB}/pullrequests`);
  expect(plain.reviewers).toBeUndefined();
  const [full] = await client.getAll<PullRequest>(`${WEB}/pullrequests`, { query: { fields: LIST_FIELDS } });
  expect(full.reviewers).toBeDefined();
  expect((await client.getAll<PullRequest>(`${WEB}/pullrequests`, { query: { state: ['MERGED', 'DECLINED'] } })).map((p) => p.state).sort()).toEqual(['DECLINED', 'MERGED', 'MERGED', 'MERGED']);
});

test('comments thread, resolve and stay behind when deleted', async () => {
  const { client } = mockClient();
  const { id } = await byTitle(client, 'Apply discounts');
  const base = `${WEB}/pullrequests/${id}/comments`;
  const root = await client.post<Comment>(base, { content: { raw: 'Why?' }, inline: { path: 'src/cart/cart.ts', to: 2 } });
  const reply = await client.post<Comment>(base, { content: { raw: 'Because' }, parent: { id: root.id } });
  expect(reply.inline).toMatchObject({ path: 'src/cart/cart.ts', to: 2, from: null });
  await client.post(`${base}/${root.id}/resolve`);
  await expect(client.post(`${base}/${root.id}/resolve`)).rejects.toMatchObject({ kind: 'conflict' });
  await expect(client.post(`${base}/${reply.id}/resolve`)).rejects.toMatchObject({ kind: 'forbidden' });
  await client.delete(`${base}/${root.id}`);
  expect((await client.getAll<Comment>(base, { query: { pagelen: 100 } })).find((c) => c.id === root.id)).toMatchObject({ deleted: true, content: { raw: '' } });
});

test('completing the task, approval and passing build let a blocked pull request merge', async () => {
  const { client, db } = mockClient();
  const pr = await byTitle(client, 'Apply discounts');
  const base = `${WEB}/pullrequests/${pr.id}`;
  const blocking = async () => (await client.get<{ values: MergeCheck[] }>(`${base}/mergeability/checks`)).values.filter((c) => c.blocking).map((c) => (c.type === 'standard_merge_check' ? c.check.kind : c.type));
  expect(await blocking()).toEqual(['minimum_approvals', 'no_changes_requested', 'failed_builds', 'resolved_tasks']);
  await expect(mergePullRequest(client, { ...web, id: pr.id }, squash)).rejects.toThrow('4 failed merge checks');
  const open = (await client.getAll<Task>(`${base}/tasks`)).find((t) => t.state === 'UNRESOLVED')!;
  await client.put(`${base}/tasks/${open.id}`, { state: 'RESOLVED' });
  await client.post(`${base}/approve`);
  expect(await blocking()).toEqual(['no_changes_requested', 'failed_builds']);
  // A new commit has no failed build.
  db.repo({ workspace: 'northwind', repo_slug: 'storefront-web' }).git.commit('feature/cart-discounts', { 'x.txt': 'x\n' }, { message: 'x', author: 'priya', date: new Date().toISOString() });
  expect(await blocking()).toEqual(['no_changes_requested']);
});

test.each(['merge_commit', 'squash', 'fast_forward'] as const)('%s really changes the destination branch', async (strategy) => {
  const { client, db } = mockClient();
  const { git } = db.repo({ workspace: 'northwind', repo_slug: 'payments-api' });
  const pr = await byTitle(client, 'Require idempotency', 'payments-api');
  const before = git.resolve('main')!;
  await mergePullRequest(client, { workspace: 'northwind', repo: 'payments-api', id: pr.id }, { strategy, closeSourceBranch: true });
  const after = git.resolve('main')!;
  expect(after.tree['internal/charge/charge.go']).toContain('IdempotencyKey');
  expect(after.parents).toHaveLength(strategy === 'merge_commit' ? 2 : 1);
  expect(after.parents[0]).toBe(before.hash);
  expect(git.branches.has('feature/idempotency-keys')).toBe(false);
  expect(await client.getText(`/repositories/northwind/payments-api/pullrequests/${pr.id}/diff`)).toContain('+\tIdempotencyKey string');
});

test('fast forward is refused when the destination has moved', async () => {
  const { client } = mockClient();
  const { id } = await byTitle(client, 'Round half');
  await expect(mergePullRequest(client, { ...web, id }, { strategy: 'fast_forward', closeSourceBranch: false })).rejects.toThrow('Unable to fast forward');
});

test('conflicts are reported and stop the merge', async () => {
  const { client } = mockClient();
  const { id } = await byTitle(client, 'Explain how to contribute');
  expect(await client.getAll<FileConflict>(`${WEB}/pullrequests/${id}/conflicts`)).toMatchObject([{ path: 'README.md', scenario: 'content' }]);
  await expect(mergePullRequest(client, { ...web, id }, squash)).rejects.toThrow('merge conflicts');
});

test('a merge queue takes the pull request, and lets it go', async () => {
  const { client } = mockClient();
  const pr = await byTitle(client, 'Tag the production', 'infrastructure');
  const ref = { workspace: 'northwind', repo: 'infrastructure', id: pr.id };
  expect(await mergePullRequest(client, ref, squash, fast)).toMatchObject({ status: 'queued', entry: { rank: 1 } });
  const url = `/repositories/northwind/infrastructure`;
  expect(await client.get(`${url}/pullrequests/${pr.id}`)).toMatchObject({ queued: true, state: 'OPEN' });
  const [queue] = await client.getAll<{ uuid: string }>(`${url}/merge-queues`);
  await client.delete(`${url}/merge-queues/${queue.uuid}/queue/${pr.id}`);
  expect(await client.get(`${url}/pullrequests/${pr.id}`)).toMatchObject({ queued: false, state: 'OPEN' });
});

describe('creating and editing', () => {
  const draft = { title: 'Faster builds', description: '', source: 'chore/faster-builds', destination: 'main', reviewers: [] as Account[], closeSourceBranch: false, draft: false };

  test('refuses to overwrite an open pull request between the same branches', async () => {
    const { client } = mockClient();
    const { id } = await createPullRequest(client, web, draft);
    await expect(createPullRequest(client, web, { ...draft, title: 'Again' })).rejects.toBeInstanceOf(DuplicatePullRequest);
    expect((await client.get<PullRequest>(`${WEB}/pullrequests/${id}`)).title).toBe('Faster builds');
  });
  test('explains when there is nothing to merge', async () => {
    const { client, db } = mockClient();
    db.repo({ workspace: 'northwind', repo_slug: 'storefront-web' }).git.createBranch('same', 'main');
    await expect(createPullRequest(client, web, { ...draft, source: 'same' })).rejects.toThrow('nothing to merge');
  });
  test('editing one thing keeps the reviewers and everything else', async () => {
    const { client } = mockClient();
    const { id } = await byTitle(client, 'Round half');
    const pr = await client.get<PullRequest>(`${WEB}/pullrequests/${id}`);
    const saved = await updatePullRequest(client, { ...web, id }, { title: 'Banker’s rounding' });
    expect(saved).toMatchObject({ title: 'Banker’s rounding', description: pr.description, close_source_branch: true });
    expect(saved.reviewers).toEqual(pr.reviewers);

    // Someone else edits the description; the next save of another field must not undo that.
    await client.put(`${WEB}/pullrequests/${id}`, { description: 'Explained better' });
    expect(await updatePullRequest(client, { ...web, id }, { draft: true })).toMatchObject({ description: 'Explained better', title: 'Banker’s rounding', draft: true });
  });
});

describe('waiting for a slow merge', () => {
  const ref = { workspace: 'w', repo: 'r', id: 1 };
  const task = 'https://api.bitbucket.org/2.0/repositories/w/r/pullrequests/1/merge/task-status/t';
  type Reply = [status: number, body?: unknown];
  /** Answers the merge with `merge`, polls in order, and reads of the pull request with `pr`. */
  const scripted = (merge: Reply, polls: Reply[], pr: object = { state: 'OPEN' }) => {
    const seen: string[] = [];
    const client = clientWith(async (url, { method }) => {
      seen.push(`${method} ${url.split('/pullrequests/1')[1]}`);
      const [status, body] = method === 'POST' ? merge : url === task ? (polls.shift() ?? [200, { task_status: 'PENDING' }]) : ([200, pr] as Reply);
      return { status, headers: { get: (n) => (n === 'Location' && status === 202 ? task : null) }, text: async () => (body === undefined ? '' : JSON.stringify(body)) };
    });
    return { client, seen };
  };

  test('polls the Location until it succeeds, ignoring a dropped poll', async () => {
    const onWaiting = jest.fn();
    const { client, seen } = scripted([202], [[200, { task_status: 'PENDING' }], [502], [200, { task_status: 'SUCCESS' }]]);
    expect(await mergePullRequest(client, ref, squash, { ...fast, onWaiting })).toEqual({ status: 'merged' });
    expect(onWaiting).toHaveBeenCalledTimes(1);
    expect(seen).toEqual(['POST /merge', ...Array(3).fill('GET /merge/task-status/t')]);
  });
  test('reports a failure found while polling', async () => {
    const { client } = scripted([202], [[400, { error: { message: 'A check failed.' } }]]);
    await expect(mergePullRequest(client, ref, squash, fast)).rejects.toThrow('A check failed.');
  });
  test('trusts the pull request when the task has expired', async () => {
    const { client } = scripted([202], [], { state: 'MERGED' });
    expect(await mergePullRequest(client, ref, squash, fast)).toEqual({ status: 'merged' });
  });
  test('gives up waiting without calling it a failure', async () => {
    const { client } = scripted([202], []);
    expect(await mergePullRequest(client, ref, squash, fast)).toEqual({ status: 'unfinished' });
  });
  test('409 says a branch moved', async () => {
    const { client } = scripted([409], []);
    await expect(mergePullRequest(client, ref, squash)).rejects.toThrow('One of the branches changed');
  });
  test('555 checks whether the merge went through anyway', async () => {
    await expect(mergePullRequest(scripted([555], []).client, ref, squash)).rejects.toThrow('took too long');
    expect(await mergePullRequest(scripted([555], [], { state: 'MERGED' }).client, ref, squash)).toEqual({ status: 'merged' });
  });
  test('stops polling when the screen closes', async () => {
    const controller = new AbortController();
    const { client } = scripted([202], []);
    const merging = mergePullRequest(client, ref, squash, { signal: controller.signal, delays: [10_000], onWaiting: () => controller.abort() });
    await expect(merging).rejects.toThrow('Aborted');
  });
});
