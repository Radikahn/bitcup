import type { Page } from '@/api/client';
import type { Branch, Commit, Comment, DiffStat, Repository, TreeEntry } from '@/api/models';
import { mockClient } from '@/test-utils';
import { directoryPath, getBranch, refPath, repoPath, resolveRef, srcPath } from '../api';
import { commitChange, describeCommitFailure } from '../commit-changes';
import { repositoryQuery } from '../screens/repository-list';
import type { Download } from '../types';
import { multipartFile, storedName } from '../upload';

const web = { workspace: 'northwind', repo: 'storefront-web' };
const head = async (client: ReturnType<typeof mockClient>['client'], name = 'main') => (await getBranch(client, web, name))!.target.hash;

test('resolves branches with slashes, tags, short hashes and nonsense', async () => {
  const { client } = mockClient();
  const branch = await resolveRef(client, web, 'feature/cart-discounts');
  expect(branch.kind).toBe('branch');
  expect((await resolveRef(client, web, 'v1.0.0')).kind).toBe('tag');
  expect(await resolveRef(client, web, branch.hash.slice(0, 8))).toMatchObject({ kind: 'commit', hash: branch.hash });
  await expect(resolveRef(client, web, 'no/such/ref')).rejects.toMatchObject({ kind: 'not-found' });
});

test('a slashed branch name cannot be used where a commit belongs', async () => {
  const { client } = mockClient();
  await expect(client.getText(`${repoPath(web)}/src/feature/cart-discounts/README.md`)).rejects.toMatchObject({ kind: 'not-found' });
});

test('a commit keeps unusual names and exact bytes, and shows up in history and diffs', async () => {
  const { client } = mockClient();
  const parent = await head(client);
  const content = 'a+b & c=d %20\r\nsecond\n';
  const files = { 'docs/ü #1 (100%).txt': content, message: 'a file called message', 'docs/architecture.md': null };
  const hash = await commitChange(client, web, { message: 'Odd names', branch: 'main', parent, files });

  expect(await head(client)).toBe(hash);
  expect(await client.getText(srcPath(web, hash, 'docs/ü #1 (100%).txt'))).toBe(content);
  expect(await client.getText(srcPath(web, hash, 'message'))).toBe('a file called message');
  const stats = await client.getAll<DiffStat>(`${repoPath(web)}/diffstat/${hash}`);
  expect(stats.map((s) => [s.status, (s.new ?? s.old)!.path])).toEqual([
    ['removed', 'docs/architecture.md'],
    ['added', 'docs/ü #1 (100%).txt'],
    ['added', 'message'],
  ]);
  const history = await client.get<Page<{ commit: Commit }>>(`${repoPath(web)}/filehistory/${hash}/message`);
  expect(history.values[0].commit.message).toBe('Odd names');
  const root = await client.getAll<TreeEntry>(directoryPath(web, hash), { query: { pagelen: 3 } });
  expect(root.filter((e) => e.type === 'commit_directory').map((e) => e.path)).toEqual(['assets', 'docs', 'scripts', 'src', 'vendor']);
});

test('committing to a new branch leaves the old one alone', async () => {
  const { client } = mockClient();
  const parent = await head(client);
  const hash = await commitChange(client, web, { message: 'Try it', branch: 'sam/try', parent, files: { 'README.md': 'new' } });
  expect(await head(client)).toBe(parent);
  expect(await head(client, 'sam/try')).toBe(hash);
  const ahead = await client.get<Page<Commit>>(`${repoPath(web)}/commits`, { query: { include: hash, exclude: parent } });
  expect(ahead.values.map((c) => c.message)).toEqual(['Try it']);
  // "source..destination", as Bitbucket orders it.
  expect(await client.getText(`${repoPath(web)}/diff/${hash}..${parent}`)).toContain('+new');
});

test('a moved head is refused, and told apart from a restricted branch', async () => {
  const { client } = mockClient();
  const parent = await head(client);
  await commitChange(client, web, { message: 'Someone else', branch: 'main', parent, files: { 'a.txt': '1' } });
  const error = await commitChange(client, web, { message: 'Mine', branch: 'main', parent, files: { 'b.txt': '2' } }).catch((e) => e);
  expect(describeCommitFailure(error).kind).toBe('moved');
  const restricted = new Error('Push access has been disabled for branch main');
  expect(describeCommitFailure(restricted).kind).toBe('restricted');
});

test('the first commit to an empty repository creates its main branch', async () => {
  const { client } = mockClient();
  const empty = { workspace: 'sam-rivera', repo: 'recipe-box' };
  await expect(client.get(`${repoPath(empty)}/src`)).rejects.toThrow('This repository is empty');
  expect(await getBranch(client, empty, 'main')).toBeNull();
  await commitChange(client, empty, { message: 'Add README', branch: 'main', files: { 'README.md': '# Recipes' } });
  expect((await getBranch(client, empty, 'main'))?.target.message).toBe('Add README');
});

test('branches and tags can be created and deleted, but not the main branch', async () => {
  const { client } = mockClient();
  const hash = await head(client);
  await client.post(`${repoPath(web)}/refs/branches`, { name: 'release/2.0', target: { hash } });
  await client.post(`${repoPath(web)}/refs/tags`, { name: 'v2/rc', target: { hash } });
  expect((await resolveRef(client, web, 'v2/rc')).hash).toBe(hash);
  await expect(client.post(`${repoPath(web)}/refs/branches`, { name: 'release/2.0', target: { hash } })).rejects.toThrow('already exists');
  await client.delete(refPath(web, 'branches', 'release/2.0'));
  await client.delete(refPath(web, 'tags', 'v2/rc'));
  expect(await getBranch(client, web, 'release/2.0')).toBeNull();
  await expect(client.delete(refPath(web, 'branches', 'main'))).rejects.toThrow('Cannot delete the main branch');
  const found = await client.getAll<Branch>(`${repoPath(web)}/refs/branches`, { query: { q: 'name ~ "CART"' } });
  expect(found.map((b) => b.name)).toEqual(['feature/cart-discounts']);
});

test('repositories can be created, renamed, forked and deleted', async () => {
  const { client } = mockClient();
  const made = await client.post<Repository>('/repositories/northwind/gift-cards', { name: 'Gift Cards', is_private: true, project: { key: 'STORE' } });
  expect(made).toMatchObject({ full_name: 'northwind/gift-cards', name: 'Gift Cards', project: { key: 'STORE' } });
  await expect(client.post('/repositories/northwind/gift-cards', { is_private: true })).rejects.toMatchObject({
    fields: { name: ['northwind already has a repository with this name.'] },
  });
  await expect(client.post('/repositories/northwind/open', { is_private: false, project: { key: 'STORE' } })).rejects.toThrow('Private projects');

  const renamed = await client.put<Repository>('/repositories/northwind/gift-cards', { name: 'Vouchers' });
  expect(renamed.full_name).toBe('northwind/vouchers');
  await expect(client.get('/repositories/northwind/gift-cards')).rejects.toMatchObject({ kind: 'not-found' });

  const fork = await client.post<Repository>(`${repoPath(web)}/forks`, { name: 'web-fork', workspace: { slug: 'northwind' } });
  expect(fork.parent?.full_name).toBe('northwind/storefront-web');
  expect((await client.getAll<Repository>(`${repoPath(web)}/forks`)).map((r) => r.full_name)).toContain('northwind/web-fork');

  await client.delete('/repositories/northwind/vouchers');
  await expect(client.get('/repositories/northwind/vouchers')).rejects.toMatchObject({ kind: 'not-found' });
});

test('downloads keep their bytes and are named the way Bitbucket names them', async () => {
  const { client } = mockClient();
  const base = `${repoPath(web)}/downloads`;
  const { body, contentType } = multipartFile('files', 'my report ü #1.txt', new TextEncoder().encode('héllo\n'));
  await client.send('POST', base, body, undefined, { 'Content-Type': contentType });
  const list = await client.getAll<Download>(base);
  expect(list[0]).toMatchObject({ name: 'my_report_ü_1.txt', size: 7 });
  expect(await client.getText(`${base}/${encodeURIComponent(list[0].name)}`)).toBe('héllo\n');
  await client.delete(`${base}/${encodeURIComponent(list[0].name)}`);
  expect((await client.getAll<Download>(base)).map((d) => d.name)).not.toContain(list[0].name);
});

test('predicts the names Bitbucket gives uploads', () => {
  // Pairs observed on the real service.
  expect(storedName('  lead  two.txt')).toBe('lead__two.txt');
  expect(storedName('b&c (1)+x~y.txt')).toBe('bc_1xy.txt');
  expect(storedName('Ünï-ß ø.txt'.normalize('NFC'))).toBe('Ünï-ß_ø.txt'.normalize('NFC'));
  expect(storedName('my résumé 日本 #1.bin'.normalize('NFD'))).toBe('my_resume_日本_1.bin');
  expect(storedName('emoji🎉z.txt')).toBe('emojiz.txt');
});

test('commit comments and approval', async () => {
  const { client } = mockClient();
  const url = `${repoPath(web)}/commit/${await head(client)}`;
  const comment = await client.post<Comment>(`${url}/comments`, { content: { raw: 'Nice' }, inline: { path: 'README.md', to: 1 } });
  await client.put(`${url}/comments/${comment.id}`, { content: { raw: 'Very nice' } });
  await client.delete(`${url}/comments/${comment.id}`);
  expect((await client.getAll<Comment>(`${url}/comments`))[0]).toMatchObject({ deleted: true, inline: { to: 1 } });
  await client.post(`${url}/approve`);
  await expect(client.post(`${url}/approve`)).rejects.toMatchObject({ kind: 'conflict' });
  await client.delete(`${url}/approve`);
});

test('repositories are found by the name in their URL as well as their title', async () => {
  const { client } = mockClient();
  await client.post('/repositories/northwind/till-app', { scm: 'git', name: 'Point of sale', is_private: true });
  const q = repositoryQuery({ search: 'till-app', project: '', language: '' });
  expect((await client.getAll<Repository>('/repositories/northwind', { query: { q } })).map((r) => r.name)).toEqual(['Point of sale']);
});
