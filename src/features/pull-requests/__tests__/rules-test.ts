import { ApiError } from '@/api/errors';
import type { Commit, PullRequest } from '@/api/models';
import { toTimeline } from '../activity';
import { explainCheck } from '../checks';
import { defaultsFrom, explainSaveError, titleFromBranch } from '../draft';
import { allowedStrategies } from '../merge';
import { codeUrl } from '../queries';
import type { ActivityEntry, MergeCheck, PullRequestUpdate } from '../types';

const standard = (kind: string, requirement: object, observed: object, extra: Partial<MergeCheck> = {}) =>
  ({ type: 'standard_merge_check', status: 'FAILED', required: true, blocking: true, check: { kind }, requirement, observed, ...extra }) as MergeCheck;

test('merge checks are explained in plain words', () => {
  // Payloads as the live API returned them in December 2026.
  expect(explainCheck(standard('minimum_approvals', { minimum_approvals: 2 }, { approval_count: 0 }))).toMatchObject({ title: 'Needs 2 approvals', outcome: 'blocking' });
  expect(explainCheck(standard('minimum_approvals', { minimum_approvals: 2 }, { approval_count: 1 })).title).toBe('Needs 1 more approval');
  expect(explainCheck(standard('minimum_default_reviewer_approvals', { minimum_default_reviewer_approvals: 1 }, { default_reviewer_approval_count: 0 })).title).toBe(
    'Needs 1 approval from default reviewers',
  );
  expect(explainCheck(standard('failed_builds', { failed_builds_allowed: false }, { failed_build_count: 1 }))).toMatchObject({ title: '1 build failed', fix: 'builds' });
  expect(explainCheck(standard('resolved_tasks', { unresolved_tasks_allowed: false }, { unresolved_task_count: 3 }))).toMatchObject({ title: '3 tasks left to do', fix: 'tasks' });
  expect(explainCheck(standard('maximum_commits_behind', { maximum_commits_behind: 0 }, { counted_behind: 0, behind_truncated: true })).title).toBe('The source branch is too far behind');
});

test('a failed check that is not enforced is only a warning', () => {
  const check = standard('minimum_approvals', { minimum_approvals: 1 }, { approval_count: 0 }, { required: false, blocking: false });
  expect(explainCheck(check).outcome).toBe('warning');
});

test('states, conflicts, unknown results and unfamiliar checks still make sense', () => {
  const base = { status: 'FAILED', required: true, blocking: true } as const;
  expect(explainCheck({ ...base, type: 'pullrequest_state_check', state: 'DRAFT' }).title).toBe('This is still a draft');
  expect(explainCheck({ ...base, type: 'pullrequest_state_check', state: 'OPEN' }).title).toBe('Already being merged');
  expect(explainCheck({ ...base, type: 'git_mergeability_check', reason: 'conflicts' }).fix).toBe('conflicts');
  expect(explainCheck({ ...base, type: 'git_mergeability_check', status: 'UNKNOWN', blocking: false })).toMatchObject({ title: "Couldn't check for conflicts", outcome: 'warning' });
  expect(explainCheck({ ...base, type: 'merge_queue_check', queued: false, merge_queue: { uuid: 'q', name: 'main', state: 'DRAINING' } }).title).toBe('The main merge queue is finishing up');
  expect(explainCheck({ ...base, type: 'custom_pre_merge_check', check: { name: 'Licence scan' }, message: 'GPL found' })).toMatchObject({ title: 'Licence scan', detail: 'GPL found' });
  expect(explainCheck(standard('signed_commits_only', {}, {})).title).toBe('Signed commits only');
});

test('strategies are limited to the destination branch and the queue', () => {
  const pr = { destination: { branch: { name: 'main', merge_strategies: ['squash', 'fast_forward'], default_merge_strategy: 'fast_forward' } } } as PullRequest;
  expect(allowedStrategies(pr, false)).toEqual({ options: ['squash', 'fast_forward'], initial: 'fast_forward' });
  expect(allowedStrategies(pr, true)).toEqual({ options: ['squash'], initial: 'squash' });
});

test('titles and descriptions come from commits and branch names', () => {
  const commit = (message: string) => ({ message }) as Commit;
  expect(defaultsFrom('x', [commit('Fix rounding\n\nBecause money.\n')])).toEqual({ title: 'Fix rounding', description: 'Because money.' });
  expect(defaultsFrom('feature/cart-discounts', [commit('Second'), commit('First\n\nbody')])).toEqual({ title: 'Cart discounts', description: '- First\n- Second' });
  expect(titleFromBranch('bugfix/SHOP-12-empty_cart')).toBe('SHOP-12 empty cart');
});

test('creation errors are explained', () => {
  const error = (message: string) => (explainSaveError(new ApiError('invalid', message, 400)) as Error).message;
  expect(error('There are no changes to be pulled')).toMatch('nothing to merge');
  expect(error('branch not found: feature/x')).toBe('The branch feature/x no longer exists.');
  expect(error('Sam is the author and cannot be included as a reviewer.')).toMatch('Sam is the author');
});

test('code is fetched from the redirect target, not through the redirect', () => {
  const ref = { workspace: 'w', repo: 'diff', id: 3 };
  const base = 'https://api.bitbucket.org/2.0/repositories/w/diff';
  const pr = { links: { diff: { href: `${base}/diff/w/diff:aaa%0Dbbb?from_pullrequest_id=3&topic=true` } } };
  expect(codeUrl(ref, pr, 'diff')).toBe(pr.links.diff.href);
  expect(codeUrl(ref, pr, 'conflicts')).toBe(`${base}/file-conflicts/w/diff:aaa%0Dbbb`);
  expect(codeUrl(ref, { links: {} }, 'conflicts')).toBe('/repositories/w/diff/pullrequests/3/conflicts');
});

describe('activity', () => {
  const update = (date: string, hash: string, changes: PullRequestUpdate['changes'] = {}): ActivityEntry => ({
    update: { state: 'OPEN', date, author: null, changes, source: { branch: { name: 's' }, commit: { hash } } },
  });
  const log = [update('4', 'b', { draft: { old: true, new: false } }), update('3', 'b'), {}, update('2', 'a'), update('1', 'a')];

  test('names pushes, hides bookkeeping entries and survives empty ones', () => {
    expect(toTimeline(log, false).map((i) => i.what)).toEqual(['marked this as ready for review', 'pushed new commits', 'opened this pull request']);
  });
  test('waits for older pages before describing the oldest update', () => {
    expect(toTimeline(log.slice(0, 2), true).map((i) => i.what)).toEqual(['marked this as ready for review']);
  });
  test('says which file a comment is on, using the comments endpoint', () => {
    const comment = { id: 1, created_on: '1', updated_on: '1', content: { raw: 'Hi' }, user: null };
    const inLog = { comment: { ...comment, inline: {} } } as ActivityEntry;
    expect(toTimeline([inLog], false, [{ ...comment, inline: { path: 'a.ts', to: 1 } }])[0].what).toBe('commented on a.ts');
    expect(toTimeline([inLog], false)[0].what).toBe('commented on the code');
  });
});
