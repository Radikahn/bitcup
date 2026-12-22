import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { Alert } from 'react-native';

import { BitbucketClient } from '@/api/client';
import type { Repository } from '@/api/models';
import { links } from '@/lib/links';
import { demoTransport } from '@/mocks/demo';
import { MockServer } from '@/mocks/server';
import { renderApp } from '@/test-utils';
import { commitChange } from '../commit-changes';
import { multipartFile } from '../upload';

// Each step waits on the sample server's simulated latency.
jest.setTimeout(30_000);

const REPO = '/repo/northwind/storefront-web';
const demo = new BitbucketClient({ getAuthorization: async () => null, onUnauthorized: async () => false }, demoTransport);

jest.useFakeTimers();

/** The sample server answers on a timer, so move the clock while asking it something directly. */
async function served<T>(request: Promise<T>): Promise<T> {
  await act(() => jest.advanceTimersByTimeAsync(500));
  return request;
}

const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
beforeEach(() => alert.mockClear());

/** Presses a button in the most recent native alert. */
async function answer(title: string | RegExp, button: string) {
  await waitFor(() => expect(alert).toHaveBeenLastCalledWith(expect.stringMatching(title), expect.anything(), expect.anything(), expect.anything()));
  const buttons = alert.mock.calls.at(-1)![2]!;
  await act(async () => buttons.find((b) => b.text === button)!.onPress!());
}
const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));
const type = async (label: string, value: string) => fireEvent.changeText(await screen.findByLabelText(label), value);

test('the overview shows the README and latest commit', async () => {
  await renderApp(REPO);
  expect(await screen.findByText('Customer-facing store: catalogue, cart and checkout.')).toBeTruthy();
  expect(await screen.findByText('Add brand assets and docs')).toBeTruthy();
  expect(await screen.findByText('README.md')).toBeTruthy();
  expect(await screen.findByText(/The Northwind storefront/)).toBeTruthy();
  expect(screen.getByText('https://sam@bitbucket.org/northwind/storefront-web.git')).toBeTruthy();
});

test('an empty repository explains how to push', async () => {
  await renderApp('/repo/sam-rivera/recipe-box');
  expect(await screen.findByText('This repository is empty')).toBeTruthy();
  expect(screen.getByText(/git remote add origin git@ssh.bitbucket.org:sam-rivera\/recipe-box.git/)).toBeTruthy();
});

test('a repository without a main branch can be started with a README', async () => {
  const get = BitbucketClient.prototype.get;
  const spy = jest.spyOn(BitbucketClient.prototype, 'get').mockImplementation(async function (this: BitbucketClient, url, ...rest) {
    const data = await get.call(this, url, ...rest);
    return (url === '/repositories/sam-rivera/recipe-box' ? { ...(data as object), mainbranch: null } : data) as never;
  });
  await renderApp('/repo/sam-rivera/recipe-box');
  await fireEvent.press(await screen.findByText('Add a README'));
  expect((await screen.findByLabelText('File path')).props.value).toBe('README.md');
  spy.mockRestore();
});

test('a fork links to its parent, and back returns to the fork', async () => {
  await renderApp('/repo/sam-rivera/storefront-web');
  await fireEvent.press(await screen.findByText('Forked from'));
  await waitFor(() => expect(screen).toHavePathname(REPO));
  await act(() => router.back());
  await waitFor(() => expect(screen).toHavePathname('/repo/sam-rivera/storefront-web'));
});

test('folders push onto the stack and files open from them', async () => {
  await renderApp(REPO);
  await act(() => router.push(`${REPO}/source`));
  await press('Folder docs');
  expect(await screen.findByText('architecture.md')).toBeTruthy();
  await fireEvent.press(screen.getByText('Launch plan #2 (100% ready).md'));
  expect(await screen.findByText(/Gift cards/)).toBeTruthy();
  await act(() => router.back());
  expect(await screen.findByText('architecture.md')).toBeTruthy();
  await act(() => router.back());
  expect(await screen.findByRole('button', { name: 'Folder docs' })).toBeTruthy();
});

test.each([
  ['docs/latest.md', 'Symbolic link'],
  ['vendor/design-tokens', 'Submodule'],
  ['assets/catalogue.db', 'Binary file'],
  ['assets/hero.psd', 'Stored with Git LFS'],
])('%s is described honestly', async (path, heading) => {
  await renderApp(`${REPO}/file?path=${encodeURIComponent(path)}`);
  expect(await screen.findByText(heading)).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Edit file' })).toBeNull();
});

test('a file offers one way to copy it, in source and as a rendered page', async () => {
  await renderApp(`${REPO}/file?path=README.md`);
  expect(await screen.findByRole('button', { name: 'Copy contents' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Copy file' })).toBeNull();
  await fireEvent.press(screen.getByRole('radio', { name: 'Raw' }));
  expect(await screen.findByRole('button', { name: 'Copy file' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Copy contents' })).toBeNull();
});

test('editing a file on a new branch commits it and shows the commit', async () => {
  await renderApp(`${REPO}/file?path=README.md`);
  await press('Edit file');
  await type('Contents', '# Rewritten\n');
  await fireEvent.press(await screen.findByRole('radio', { name: 'New branch' }));
  await type('New branch name', 'sam/readme');
  await type('Commit message', 'Rewrite the README');
  await press('Commit changes');
  await answer(/Committed to sam\/readme/, 'Cancel');
  expect(await screen.findByText('Rewrite the README')).toBeTruthy();
  expect(await screen.findByText('1 file')).toBeTruthy();
  const branch = await served(demo.get<{ target: { message: string } }>('/repositories/northwind/storefront-web/refs/branches/sam%2Freadme'));
  expect(branch.target.message).toBe('Rewrite the README');
});

test('editing keeps a byte order mark and Windows line endings', async () => {
  await renderApp(REPO);
  const web = { workspace: 'northwind', repo: 'storefront-web' };
  await served(commitChange(demo, web, { message: 'From Windows', branch: 'main', files: { 'build.ps1': '\uFEFFone\r\ntwo\r\n' } }));
  await act(() => router.push(`${REPO}/edit-file?ref=main&path=build.ps1`));
  // iOS shows the field without the mark, and reports edits without it.
  expect((await screen.findByLabelText('Contents')).props.value).toBe('one\ntwo\n');
  await type('Contents', 'one\ntwo\nthree\n');
  await press('Commit changes');
  await waitFor(() => expect(screen.queryByLabelText('Contents')).toBeNull());
  expect(await served(demo.getText('/repositories/northwind/storefront-web/src/main/build.ps1'))).toBe('\uFEFFone\r\ntwo\r\nthree\r\n');
});

test('unsaved edits are protected, and a branch that moved is explained', async () => {
  await renderApp(`${REPO}/file?path=package.json`);
  await press('Edit file');
  await type('Contents', '{}\n');
  await act(() => router.back());
  await answer('Discard changes?', 'Cancel');
  expect(screen.getByLabelText('Contents').props.value).toBe('{}\n');

  await served(
    demo.send('POST', '/repositories/northwind/storefront-web/src', 'message=Meanwhile&branch=main&%2Fother.txt=1', undefined, {
      'Content-Type': 'application/x-www-form-urlencoded',
    }),
  );
  await press('Commit changes');
  expect(await screen.findByText(/has new commits, but none changed this file/)).toBeTruthy();
  await press('Commit changes');
  await waitFor(() => expect(screen.queryByLabelText('Contents')).toBeNull());
  expect(await served(demo.getText('/repositories/northwind/storefront-web/src'))).toContain('other.txt');
});

test('a file that can’t be shown can still be deleted after an unrelated push', async () => {
  const web = { workspace: 'northwind', repo: 'storefront-web' };
  await renderApp(REPO);
  await act(() => router.push(`${REPO}/edit-file?path=assets%2Fcatalogue.db&remove=1`));
  await screen.findByRole('button', { name: 'Delete file' });
  await served(commitChange(demo, web, { message: 'Meanwhile', branch: 'main', files: { 'other.txt': '1' } }));
  await press('Delete file');
  await answer('Delete catalogue.db?', 'Delete');
  expect(await screen.findByText(/has new commits, but none changed this file/)).toBeTruthy();

  await served(commitChange(demo, web, { message: 'New catalogue', branch: 'main', files: { 'assets/catalogue.db': '\0' } }));
  await press('Delete file');
  await answer('Delete catalogue.db?', 'Delete');
  expect(await screen.findByText(/This file was changed on main/)).toBeTruthy();
});

test('a commit to a branch shows on its open pull request underneath', async () => {
  await renderApp(`${REPO}/pull-requests/6`);
  const files = (await screen.findByText(/^\d+ files?, \+/)).props.children as string;
  await act(() => router.push(`${REPO}/edit-file?ref=fix%2Fcurrency-rounding&new=NOTES.md`));
  await type('Contents', 'Rounding notes\n');
  await press('Commit changes');
  await waitFor(() => expect(screen).toHavePathname(`${REPO}/pull-requests/6`));
  expect(await screen.findByText(new RegExp(`^${parseInt(files, 10) + 1} files`))).toBeTruthy();
});

test('images in a file on a tag with a slash are found', async () => {
  const asked = jest.spyOn(BitbucketClient.prototype, 'mediaSource');
  await renderApp(REPO);
  const web = { workspace: 'northwind', repo: 'storefront-web' };
  const hash = await served(commitChange(demo, web, { message: 'Add a guide', branch: 'main', files: { 'docs/guide.md': '![Our logo](../assets/logo.svg)\n' } }));
  await served(demo.post('/repositories/northwind/storefront-web/refs/tags', { name: 'release/1.0', target: { hash } }));
  await act(() => router.push(links.file(web, 'docs/guide.md', 'release/1.0')));
  // The demo shows the image's description, but only after asking for it.
  expect(await screen.findByText('Our logo')).toBeTruthy();
  expect(asked).toHaveBeenCalledWith(`/repositories/northwind/storefront-web/src/${hash}/assets/logo.svg`);
});

test('names that look like escapes open the right file', async () => {
  await renderApp(REPO);
  const files = { 'docs/50%25 off.md': '# The right one\n', 'docs/50% off.md': '# The wrong one\n' };
  await served(commitChange(demo, { workspace: 'northwind', repo: 'storefront-web' }, { message: 'Odd names', branch: 'main', files }));
  await act(() => router.push(links.file({ workspace: 'northwind', repo: 'storefront-web' }, 'docs/50%25 off.md')));
  expect(await screen.findByText('The right one')).toBeTruthy();
  await press('Edit file');
  expect((await screen.findByLabelText('Contents')).props.value).toBe('# The right one\n');
});

test('the main branch cannot be deleted; others ask first', async () => {
  await renderApp(`${REPO}/branches`);
  await press('main, main branch, show actions');
  expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  await press('fix/currency-rounding, show actions');
  expect((await screen.findAllByText('1 ahead, 2 behind')).length).toBeGreaterThan(0);
  await press('Delete');
  await answer('Delete branch fix/currency-rounding?', 'Delete');
  await waitFor(() => expect(screen.queryByText('fix/currency-rounding')).toBeNull());
});

test('changing a branch does not count every other branch again', async () => {
  const handle = jest.spyOn(MockServer.prototype, 'handle');
  const counted = () => handle.mock.calls.filter(([, url]) => url.includes('exclude=')).length;
  await renderApp(`${REPO}/branches`);
  await screen.findAllByText(/ ahead, .* behind/);
  await act(() => jest.advanceTimersByTimeAsync(1000));
  const before = counted();
  await press('fix/currency-rounding, show actions');
  await press('Delete');
  await answer('Delete branch fix/currency-rounding?', 'Delete');
  await waitFor(() => expect(screen.queryByText('fix/currency-rounding')).toBeNull());
  await act(() => jest.advanceTimersByTimeAsync(1000));
  expect(counted()).toBe(before);
  handle.mockRestore();
});

test('a tag can be created from a commit', async () => {
  await renderApp(`${REPO}/tags?from=v1.0.0`);
  await type('Tag name', 'v1.0.1');
  await press('Create tag');
  expect(await screen.findByRole('button', { name: /^v1\.0\.1,/ })).toBeTruthy();
});

test('commits can be approved and commented on', async () => {
  const branch = await served(
    demo.get<{ target: { hash: string } }>('/repositories/northwind/storefront-web/refs/branches/feature%2Fcart-discounts'),
  );
  await renderApp(`${REPO}/commit/${branch.target.hash}`);
  expect(await screen.findByText('Approved by Jonas Lindqvist')).toBeTruthy();
  expect(await screen.findByText('#5 · open')).toBeTruthy();
  await press('Approve');
  expect(await screen.findByText('Approved by Jonas Lindqvist, you')).toBeTruthy();
  expect(await screen.findByText(/discounts apply before or after tax/)).toBeTruthy();
  await type('Comment on this commit', 'Ship it');
  await press('Comment');
  expect(await screen.findByText('Ship it')).toBeTruthy();
});

test('comparing a branch with main lists what it adds', async () => {
  await renderApp(`${REPO}/compare?from=main&to=feature%2Fcart-discounts`);
  expect(await screen.findByText('2 commits')).toBeTruthy();
  expect(await screen.findByText('3 files')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Create pull request' })).toBeTruthy();
});

test('a pull request made from a comparison goes into the branch it was compared with', async () => {
  await renderApp(`${REPO}/compare?from=fix%2Fcurrency-rounding&to=feature%2Fcart-discounts`);
  await press('Create pull request');
  expect(await screen.findByLabelText('From: feature/cart-discounts')).toBeTruthy();
  expect(screen.getByLabelText('Into: fix/currency-rounding')).toBeTruthy();
});

test('a renamed file in a commit shows what changed, not a new file', async () => {
  const { getAll, getText } = BitbucketClient.prototype;
  const all = jest.spyOn(BitbucketClient.prototype, 'getAll').mockImplementation(async function (this: BitbucketClient, url, ...rest) {
    if (/diffstat/.test(url)) return [{ status: 'renamed', lines_added: 1, lines_removed: 1, old: { path: 'src/old.ts' }, new: { path: 'src/new.ts' } }] as never[];
    return getAll.call(this, url, ...rest) as never;
  });
  const text = jest.spyOn(BitbucketClient.prototype, 'getText').mockImplementation(async function (this: BitbucketClient, url, options) {
    return /\/diff\//.test(url) ? '' : getText.call(this, url, options);
  });
  await renderApp(REPO);
  const [{ hash }] = (await served(demo.get<{ values: { hash: string }[] }>('/repositories/northwind/storefront-web/commits'))).values;
  await act(() => router.push(`${REPO}/commit/${hash}?path=src%2Fnew.ts`));
  await waitFor(() => expect(text.mock.calls.filter(([url]) => /\/diff\//.test(url)).map(([, options]) => options!.query!.path)).toEqual([['src/new.ts', 'src/old.ts']]));
  all.mockRestore();
  text.mockRestore();
});

test('forks, watchers, downloads and history list their contents', async () => {
  await renderApp(`${REPO}/forks`);
  expect(await screen.findByText('sam-rivera/storefront-web')).toBeTruthy();
  await act(() => router.push(`${REPO}/watchers`));
  expect(await screen.findByText('Priya Natarajan')).toBeTruthy();
  await act(() => router.push(`${REPO}/downloads`));
  expect(await screen.findByText('brand-kit.zip')).toBeTruthy();
  await press('Delete brand-kit.zip');
  await answer('Delete brand-kit.zip?', 'Delete');
  await waitFor(() => expect(screen.queryByText('brand-kit.zip')).toBeNull());
  await act(() => router.push(`${REPO}/file-history?path=src%2Fcart%2Fcart.ts`));
  expect(await screen.findByText('Add cart reducer')).toBeTruthy();
});

test('uploading asks before replacing a download added since the list loaded', async () => {
  await renderApp(`${REPO}/downloads`);
  await screen.findByRole('button', { name: 'Upload file' });
  const send = (name: string, text: string) => {
    const { body, contentType } = multipartFile('files', name, new TextEncoder().encode(text));
    return demo.send('POST', '/repositories/northwind/storefront-web/downloads', body, undefined, { 'Content-Type': contentType });
  };
  await served(send('notes #2 100%.txt', 'theirs'));

  jest.spyOn(DocumentPicker, 'getDocumentAsync').mockResolvedValue({ canceled: false, assets: [{ name: 'notes #2 100%.txt', uri: 'file:///picked.txt', lastModified: 0 }] });
  await press('Upload file');
  await answer('Replace notes_2_100.txt?', 'Cancel');
  expect(await served(demo.getText('/repositories/northwind/storefront-web/downloads/notes_2_100.txt'))).toBe('theirs');
});

test('a new fork opens once its copy is ready', async () => {
  await renderApp(`${REPO}/forks`);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Fork this repository' })).toBeEnabled());
  await press('Fork this repository');
  await type('Name', 'Shop copy');
  await press('Create fork');
  await waitFor(() => expect(screen).toHavePathname('/repo/northwind/shop-copy'), { timeout: 4000 });
  expect(await screen.findByText('Main branch')).toBeTruthy();
  expect(screen.queryByText('Repository currently not available.')).toBeNull();
});

test('a repository is created with a project and a README', async () => {
  await renderApp('/repo/new?workspace=northwind');
  await type('Name', 'Gift Cards');
  expect(await screen.findByRole('button', { name: 'Project: Storefront' })).toBeTruthy();
  await press('Create repository');
  await waitFor(() => expect(screen).toHavePathname('/repo/northwind/gift-cards'));
  expect(await screen.findByText('Add README')).toBeTruthy();
});

test('a new repository needs a name with a Latin letter or number', async () => {
  await renderApp('/repo/new?workspace=northwind');
  await type('Name', 'テスト');
  expect(await screen.findByText(/at least one letter from a to z/)).toBeTruthy();
});

test('says why Bitbucket refuses to update some names', async () => {
  await renderApp('/');
  await served(demo.post('/repositories/northwind/cafe', { scm: 'git', name: 'Cafe テスト', is_private: true }));
  await act(() => router.push('/repo/northwind/cafe/edit'));
  await type('Description', 'Edited');
  await press('Save changes');
  await waitFor(() => expect(alert).toHaveBeenLastCalledWith("Couldn't save", expect.stringMatching(/accented letters, other scripts or emoji/)));
  await act(() => router.push('/repo/northwind/payments-api/edit'));
  await type('Name', 'Payments API!');
  await press('Save changes');
  await waitFor(() => expect(alert).toHaveBeenLastCalledWith("Couldn't save", expect.stringMatching(/also changes the URL/)));
});

test('publishing a private repository asks first, and cancelling keeps it private', async () => {
  await renderApp('/');
  await served(demo.put('/workspaces/northwind/projects/PLAT', { name: 'Platform', key: 'PLAT', is_private: false }));
  await act(() => router.push('/repo/northwind/payments-api/edit'));
  const visibility = async () => (await served(demo.get<Repository>('/repositories/northwind/payments-api'))).is_private;
  const toggle = await screen.findByRole('switch', { name: 'Private' });
  await waitFor(() => expect(toggle).toBeEnabled());
  await fireEvent(toggle, 'valueChange', false);
  await press('Save changes');
  await answer('Make payments-api public?', 'Cancel');
  expect(await visibility()).toBe(true);
  await press('Save changes');
  await answer('Make payments-api public?', 'Make public');
  await served(Promise.resolve()); // let the save finish
  expect(await visibility()).toBe(false);
});

test('saving a description leaves alone what someone else changed since', async () => {
  await renderApp('/repo/sam-rivera/dotfiles/edit');
  await type('Description', 'Shared colours and spacing');
  expect((await served(demo.get<Repository>('/repositories/sam-rivera/dotfiles'))).is_private).toBe(false);
  await served(demo.put('/repositories/sam-rivera/dotfiles', { is_private: true, fork_policy: 'no_forks', language: 'css' }));

  await press('Save changes');
  await act(() => jest.advanceTimersByTimeAsync(1000));
  const saved = await served(demo.get<Repository>('/repositories/sam-rivera/dotfiles'));
  expect(saved).toMatchObject({ description: 'Shared colours and spacing', is_private: true, fork_policy: 'no_forks', language: 'css' });
});

test('deleting a repository requires typing its name', async () => {
  await renderApp('/repo/northwind/infrastructure/edit');
  const button = await screen.findByRole('button', { name: 'Delete repository' });
  expect(button).toBeDisabled();
  await type('Repository name', 'infrastructure');
  await press('Delete repository');
  await answer('Delete northwind/infrastructure?', 'Delete repository');
  await served(expect(demo.get('/repositories/northwind/infrastructure')).rejects.toMatchObject({ kind: 'not-found' }));
});
