import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { BitbucketClient } from '@/api/client';
import { ApiError } from '@/api/errors';
import type { Account, Comment, PullRequest } from '@/api/models';
import { commitChange } from '@/features/repositories/commit-changes';
import { demoTransport } from '@/mocks/demo';
import { renderApp } from '@/test-utils';

const web = '/repo/northwind/storefront-web/pull-requests';
const slow = { timeout: 5000 };

/** Presses a button in the native alert. */
function answer(alert: jest.SpyInstance, label: string) {
  const buttons = alert.mock.lastCall![2] as { text: string; onPress?: () => void }[];
  return act(async () => buttons.find((b) => b.text === label)!.onPress?.());
}

/** Someone else, working on the same pull request at the same time. */
const teammate = new BitbucketClient({ getAuthorization: async () => null, onUnauthorized: async () => false }, demoTransport);
const storefront = { workspace: 'northwind', repo: 'storefront-web' };
/** The sample server answers on a timer, and renderApp stops the clock. */
async function served<T>(request: Promise<T>): Promise<T> {
  await act(() => jest.advanceTimersByTimeAsync(500));
  return request;
}
const pushTo = (branch: string, files: Record<string, string>) => served(commitChange(teammate, storefront, { message: 'Sneak something in', branch, files }));
const fetchIt = (id: number) => served(teammate.get<PullRequest>(`/repositories/northwind/storefront-web/pullrequests/${id}`));
const approvedByMe = async (id: number) => (await fetchIt(id)).participants?.some((p) => p.approved && p.user?.display_name === 'Sam Rivera') ?? false;

let alert: jest.SpyInstance;
beforeEach(() => (alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {})));
afterEach(() => jest.restoreAllMocks());

test('the tab shows what needs review, and says what it covers', async () => {
  await renderApp('/pull-requests');
  // Home stays mounted behind this tab and lists the same pull requests, hence "all".
  expect(await screen.findAllByText('Apply discounts when totalling the cart', {}, slow)).toHaveLength(2);
  expect(screen.getAllByText(/^Covers all \d+ repositories in this workspace\.$/)).toHaveLength(2);
  // Both lists, and the pipeline itself on Home.
  await waitFor(() => expect(screen.getAllByText('Failed')).toHaveLength(3), slow);
  await fireEvent.press(screen.getByText('Created by me'));
  expect(await screen.findAllByText('Round half to even when converting currencies', {}, slow)).toHaveLength(2);
});

test('approving shows at once and rolls back when Bitbucket refuses', async () => {
  await renderApp(`${web}/5`);
  let refuse!: (error: unknown) => void;
  const post = jest.spyOn(BitbucketClient.prototype, 'post').mockImplementation(() => new Promise((_, reject) => (refuse = reject)));
  await fireEvent.press(await screen.findByRole('button', { name: 'Approve' }, slow));
  expect(await screen.findByRole('button', { name: 'Approved' })).toBeTruthy();
  await waitFor(() => expect(post).toHaveBeenCalled(), slow);
  await act(async () => refuse(new ApiError('forbidden', 'No access', 403)));
  expect(await screen.findByRole('button', { name: 'Approve' })).toBeTruthy();
  expect(alert).toHaveBeenCalledWith("Couldn't approve", 'No access');

  post.mockRestore();
  await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));
  expect(await screen.findByRole('button', { name: 'Approved' })).toBeTruthy();
});

test('a blocked merge explains why instead of offering the button', async () => {
  await renderApp(`${web}/5/merge`);
  expect(await screen.findByText('Fix before merging', {}, slow)).toBeTruthy();
  expect(screen.getByText('1 build failed')).toBeTruthy();
  expect(screen.getByText('1 task left to do')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Merge' })).toBeNull();
});

test('an approved pull request merges after confirmation', async () => {
  await renderApp(`${web}/6`);
  await fireEvent.press(await screen.findByRole('button', { name: 'Merge' }, slow));
  const send = jest.spyOn(BitbucketClient.prototype, 'send');
  const row = await screen.findByLabelText(/^Squash\./, {}, slow);
  await fireEvent.press(row);
  await fireEvent.press(screen.getByRole('button', { name: 'Merge' }));
  expect(alert.mock.lastCall![0]).toBe('Merge into main?');
  expect(alert.mock.lastCall![1]).toContain('fix/currency-rounding will be deleted.');
  await answer(alert, 'Merge');
  // The untouched message isn't sent, so Bitbucket can add the approvers.
  await waitFor(() => expect(send).toHaveBeenCalledWith('POST', expect.stringMatching(/merge$/), { type: 'pullrequest_merge_parameters', merge_strategy: 'squash', close_source_branch: true }), slow);
  expect(await screen.findByText('Merged', {}, slow)).toBeTruthy();
  expect(screen).toHavePathname(`${web}/6`);
});

test('creating fills in the commit, default reviewers without the author, and opens the result', async () => {
  await renderApp(`${web}/new?source=chore%2Ffaster-builds`);
  expect(await screen.findByDisplayValue('Minify with Oxc', {}, slow)).toBeTruthy();
  expect(screen.getByDisplayValue('Cuts the production build from 21s to 9s.')).toBeTruthy();
  expect(await screen.findByText('Priya Natarajan', {}, slow)).toBeTruthy();
  expect(screen.queryByText('Sam Rivera')).toBeNull();
  const create = screen.getByRole('button', { name: 'Create pull request' });
  await waitFor(() => expect(create).toBeEnabled(), slow);
  await fireEvent.press(create);
  await waitFor(() => expect(screen).toHavePathname(`${web}/9`), slow);
});

test('creating again between the same branches points to the open pull request', async () => {
  await renderApp(`${web}/new?source=feature%2Fcart-discounts`);
  expect(await screen.findByText('Already open', {}, slow)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Create pull request' })).toBeDisabled();
});

test('closing an edited form asks first, and saving does not', async () => {
  await renderApp(`${web}/7`);
  await screen.findByRole('button', { name: 'Mark as ready' }, slow);
  await act(async () => router.push(`${web}/7/edit`));
  await fireEvent.changeText(await screen.findByDisplayValue('Redeem gift cards at checkout', {}, slow), 'Pay with gift cards');
  await act(async () => router.back());
  expect(alert.mock.lastCall![0]).toBe('Discard your changes?');
  await answer(alert, 'Cancel');
  expect(screen).toHavePathname(`${web}/7/edit`);

  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(screen).toHavePathname(`${web}/7`), slow);
  expect(alert).toHaveBeenCalledTimes(1);
  expect(await screen.findAllByText('Pay with gift cards', {}, slow)).toBeTruthy();
});

test('tasks can be completed from the pull request', async () => {
  await renderApp(`${web}/5`);
  const task = await screen.findByRole('checkbox', { name: 'Add a test for two percentage discounts' }, slow);
  await fireEvent.press(task);
  expect(await screen.findByRole('checkbox', { name: 'Add a test for two percentage discounts', checked: true })).toBeTruthy();
});

test('activity shows quoted comments formatted, not as raw Markdown', async () => {
  await renderApp(`${web}/5/activity`);
  expect(await screen.findByText(/Nice split between/, {}, slow)).toBeTruthy();
  expect(screen.queryByText(/`/)).toBeNull();
});

test('a resolved conversation names who resolved it', async () => {
  await renderApp(`${web}/5`);
  expect(await screen.findByText(/^Resolved by Priya Natarajan/, {}, slow)).toBeTruthy();
});

test('conflicts name the file and how to fix it', async () => {
  await renderApp(`${web}/8/conflicts`);
  const file = await screen.findByText('README.md', {}, slow);
  expect(within(screen.root!).getByText('Both branches changed the same lines.')).toBeTruthy();
  expect(file).toBeTruthy();
  expect(screen.getByText(/git switch 'docs\/contributing'/)).toBeTruthy();
});

test('a comment on a line survives closing its sheet, and appears under the line once sent', async () => {
  await renderApp(`${web}/5/files`);
  const line = /^Added 4: /;
  await fireEvent.press((await screen.findAllByRole('button', { name: line }, slow))[0]);
  await fireEvent.changeText(await screen.findByLabelText('Write a comment'), 'Could this be a constant?');
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByLabelText('Write a comment')).toBeNull());

  await fireEvent.press(screen.getAllByRole('button', { name: line })[0]);
  expect(await screen.findByLabelText('Write a comment')).toHaveProp('value', 'Could this be a constant?');
  await fireEvent.press(screen.getByRole('button', { name: 'Comment' }));
  expect(await screen.findByText('Could this be a constant?', {}, slow)).toBeTruthy();
  expect(screen.queryByLabelText('Write a comment')).toBeNull();
});

test('a version nobody has read is not approved', async () => {
  await renderApp(`${web}/5`);
  await screen.findByRole('button', { name: 'Approve' }, slow);
  await pushTo('feature/cart-discounts', { 'src/backdoor.ts': 'export {};\n' });
  await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));
  await waitFor(() => expect(alert).toHaveBeenLastCalledWith("Couldn't approve", expect.stringContaining('has new commits')), slow);
  expect(await screen.findByRole('button', { name: 'Approve' })).toBeTruthy();
  expect(await approvedByMe(5)).toBe(false);
  // Having been told, the reader can approve the new version.
  await fireEvent.press(screen.getByRole('button', { name: 'Approve' }));
  await screen.findByRole('button', { name: 'Approved' }, slow);
  await act(() => jest.advanceTimersByTimeAsync(1000));
  expect(await approvedByMe(5)).toBe(true);
});

test('a version nobody has read is not merged', async () => {
  await renderApp(`${web}/6/merge`);
  const merge = await screen.findByRole('button', { name: 'Merge' }, slow);
  await pushTo('fix/currency-rounding', { 'src/backdoor.ts': 'export {};\n' });
  await fireEvent.press(merge);
  await answer(alert, 'Merge');
  await waitFor(() => expect(alert).toHaveBeenLastCalledWith("Couldn't merge", expect.stringContaining('has new commits')), slow);
  expect((await fetchIt(6)).state).toBe('OPEN');
});

test('a comment is not put on a line that may have moved', async () => {
  await renderApp(`${web}/5/files`);
  const line = /^Added 4: /;
  await fireEvent.press((await screen.findAllByRole('button', { name: line }, slow))[0]);
  await fireEvent.changeText(await screen.findByLabelText('Write a comment'), 'Off by one?');
  await pushTo('feature/cart-discounts', { 'src/cart/discounts.ts': '// New first line\n' });
  await fireEvent.press(screen.getByRole('button', { name: 'Comment' }));
  await waitFor(() => expect(alert).toHaveBeenLastCalledWith("Couldn't send", expect.stringContaining('has new commits')), slow);
  expect(screen.getByLabelText('Write a comment')).toHaveProp('value', 'Off by one?');
  const comments = await served(teammate.getAll<Comment>('/repositories/northwind/storefront-web/pullrequests/5/comments'));
  expect(comments.map((c) => c.content.raw)).not.toContain('Off by one?');
});

test("editing keeps a teammate's reviewers, and asks before replacing their description", async () => {
  await renderApp(`${web}/6/edit`);
  const description = await screen.findByLabelText('Description', {}, slow);
  const url = '/repositories/northwind/storefront-web/pullrequests/6';
  const { reviewers = [] } = await fetchIt(6);
  const members = await served(teammate.getAll<{ user: Account }>('/workspaces/northwind/members'));
  const added = members.map((m) => m.user).find((u) => u.display_name !== 'Sam Rivera' && !reviewers.some((r) => r.uuid === u.uuid))!;
  await served(teammate.put(url, { title: 'Round half to even', description: 'Explained better', reviewers: [...reviewers, added].map(({ uuid }) => ({ uuid })) }));

  await fireEvent.changeText(description, 'Mine');
  await fireEvent.press(screen.getByRole('button', { name: `${reviewers[0].display_name}. Remove from reviewers` }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(alert.mock.lastCall?.[0]).toBe('Replace the new description?'), slow);
  expect((await fetchIt(6)).description).toBe('Explained better');
  await answer(alert, 'Replace');
  await waitFor(() => expect(screen).not.toHavePathname(`${web}/6/edit`), slow);
  const saved = await fetchIt(6);
  expect(saved).toMatchObject({ title: 'Round half to even', description: 'Mine' });
  expect(saved.reviewers?.map((r) => r.uuid)).toEqual([...reviewers.slice(1), added].map((r) => r.uuid));
});

test('a comment on a line that changed since says so', async () => {
  await renderApp(`${web}/5/files?path=${encodeURIComponent('src/cart/discounts.ts')}`);
  expect(await screen.findByText('Worth saying here that the total never goes below zero.', {}, slow)).toBeTruthy();
  expect(screen.getByText('On an earlier version of line 5')).toBeTruthy();
});

test('in a large change, a renamed file opens as a rename with its whole conversation', async () => {
  const { getAll, getText } = BitbucketClient.prototype;
  const comment = (id: number, raw: string, extra: object) => ({ id, content: { raw }, user: null, created_on: '2026-01-01T00:00:00Z', updated_on: '2026-01-01T00:00:00Z', ...extra });
  jest.spyOn(BitbucketClient.prototype, 'getAll').mockImplementation(async function (this: BitbucketClient, url, ...rest) {
    if (/diffstat/.test(url)) return [{ status: 'renamed', lines_added: 7000, lines_removed: 1, old: { path: 'src/old.ts' }, new: { path: 'src/new.ts' } }] as never[];
    if (/comments$/.test(url)) return [comment(1, 'On the old name', { inline: { path: 'src/old.ts', from: 1, to: null } }), comment(2, 'A reply', { parent: { id: 1 } })] as never[];
    return getAll.call(this, url, ...rest) as never;
  });
  const asked = jest.spyOn(BitbucketClient.prototype, 'getText').mockImplementation(async function (this: BitbucketClient, url, options) {
    if (!options?.query?.path) return getText.call(this, url, options);
    return 'diff --git a/src/old.ts b/src/new.ts\nsimilarity index 90%\nrename from src/old.ts\nrename to src/new.ts\n--- a/src/old.ts\n+++ b/src/new.ts\n@@ -1 +1 @@\n-before\n+after\n';
  });
  await renderApp(`${web}/5/files`);
  await fireEvent.press(await screen.findByText('src/new.ts', {}, slow));
  expect(await screen.findByText('On the old name', {}, slow)).toBeTruthy();
  expect(screen.getByText('A reply')).toBeTruthy();
  expect(asked.mock.lastCall![1]!.query!.path).toEqual(['src/new.ts', 'src/old.ts']);
});

test('a task being written survives closing its sheet', async () => {
  await renderApp(`${web}/5`);
  await fireEvent.press(await screen.findByRole('button', { name: 'Add' }, slow));
  await fireEvent.changeText(await screen.findByLabelText('What needs doing?'), 'Update the docs');
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  await waitFor(() => expect(screen.queryByLabelText('What needs doing?')).toBeNull());
  await fireEvent.press(screen.getByRole('button', { name: 'Add' }));
  expect(await screen.findByLabelText('What needs doing?')).toHaveProp('value', 'Update the docs');
});

test('lists count a new comment, and drop what stops waiting for review', async () => {
  await renderApp('/pull-requests');
  const title = 'Apply discounts when totalling the cart';
  const before = (await fetchIt(5)).comment_count!;
  expect(await screen.findAllByLabelText(`${before} comments`, {}, slow)).toBeTruthy();
  await act(async () => router.push(`${web}/5`));
  await fireEvent.changeText(await screen.findByLabelText('Write a comment', {}, slow), 'One more thing');
  await fireEvent.press(screen.getByRole('button', { name: 'Comment' }));
  await screen.findByText('One more thing', {}, slow);
  await act(() => jest.advanceTimersByTimeAsync(1000));
  await act(async () => router.back());
  expect(await screen.findAllByLabelText(`${before + 1} comments`, {}, slow)).toBeTruthy();
  expect(screen.getAllByText(title)).toHaveLength(2);

  await act(async () => router.push(`${web}/5`));
  await served(teammate.put('/repositories/northwind/storefront-web/pullrequests/5', { draft: true }));
  await fireEvent.press(await screen.findByRole('checkbox', { name: 'Add a test for two percentage discounts' }, slow));
  await act(() => jest.advanceTimersByTimeAsync(1000));
  await act(async () => router.back());
  await waitFor(() => expect(screen.queryByText(title)).toBeNull(), slow);
});

test('mentions in a description show names', async () => {
  await renderApp('/');
  const { reviewers } = await fetchIt(6);
  await served(teammate.put('/repositories/northwind/storefront-web/pullrequests/6', { description: `Please look, @${reviewers![0].uuid.replace(/^\{?/, '{{').replace(/\}?$/, '}}')}` }));
  await act(async () => router.push(`${web}/6`));
  expect(await screen.findByText(`@${reviewers![0].display_name}`, {}, slow)).toBeTruthy();
});

test('reviewers can be found on any page of members', async () => {
  const { get } = BitbucketClient.prototype;
  jest.spyOn(BitbucketClient.prototype, 'get').mockImplementation(function (this: BitbucketClient, url, options) {
    return get.call(this, url, options?.query?.pagelen && /members$/.test(url) ? { ...options, query: { pagelen: 1 } } : options) as never;
  });
  await renderApp(`${web}/new?source=chore%2Ffaster-builds`);
  await fireEvent.press(await screen.findByRole('button', { name: 'Choose reviewers' }, slow));
  await fireEvent.changeText(await screen.findByLabelText('Find a person'), 'jonas');
  expect(await screen.findByRole('button', { name: 'Jonas Lindqvist' }, slow)).toBeTruthy();
});
