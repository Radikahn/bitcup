import { MockGit } from '@/mocks/git';

const meta = (message: string, day: number) => ({ message, author: 'sam', date: `2026-01-0${day}T00:00:00Z` });

test('branches diff against their merge base', () => {
  const git = new MockGit('t');
  git.commit('main', { 'a.txt': '1\n2\n3\n' }, meta('one', 1));
  git.createBranch('feature', 'main');
  git.commit('feature', { 'a.txt': '1\ntwo\n3\n', 'b.txt': 'new\n' }, meta('two', 2));
  git.commit('main', { 'c.txt': 'unrelated\n' }, meta('three', 3));

  const files = git.branchDiff('feature', 'main');
  expect(files.map((f) => [f.path, f.status, f.added, f.removed])).toEqual([
    ['a.txt', 'modified', 1, 1],
    ['b.txt', 'added', 1, 0],
  ]);
  expect(files[0].patch).toContain('@@ -1,3 +1,3 @@\n 1\n-2\n+two\n 3\n');
  expect(files[1].patch).toContain('--- /dev/null\n+++ b/b.txt\n@@ -0,0 +1,1 @@\n+new\n');
  expect(git.log('feature', 'main').map((c) => c.message)).toEqual(['two']);
});
