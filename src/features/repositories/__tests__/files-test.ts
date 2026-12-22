import type { CommitFile } from '@/api/models';
import { checkoutCommand, fileKind, findReadme, resolveLink, slugify, webUrl } from '../files';

const file = (path: string, fields: Partial<CommitFile> = {}): CommitFile => ({ type: 'commit_file', path, size: 10, ...fields });

test('file kinds follow the attributes first, then type and size', () => {
  expect(fileKind(file('a.ts'))).toBe('text');
  expect(fileKind(file('a.MD'))).toBe('markdown');
  expect(fileKind(file('a.png', { attributes: ['binary'] }))).toBe('image');
  expect(fileKind(file('a.bin', { attributes: ['binary'] }))).toBe('binary');
  expect(fileKind(file('a.png', { attributes: ['lfs', 'binary'] }))).toBe('lfs');
  expect(fileKind(file('a', { attributes: ['link'], mimetype: 'text/plain' }))).toBe('symlink');
  expect(fileKind(file('lib', { attributes: ['subrepository'] }))).toBe('submodule');
  expect(fileKind(file('a.js', { size: 500_000 }))).toBe('large');
  expect(fileKind(file('a.js', { size: 5_000_000 }))).toBe('too-large');
});

test('finds the README whatever its case and extension, preferring Markdown', () => {
  expect(findReadme(['docs', 'readme.TXT', 'ReadMe.md', 'README'])).toBe('ReadMe.md');
  expect(findReadme(['README', 'readme.rst'])).toBe('README');
  expect(findReadme(['README.md.bak', 'NOTREADME.md'])).toBeUndefined();
});

test('symlink targets stay inside the repository', () => {
  expect(resolveLink('docs/latest.md', 'architecture.md')).toBe('docs/architecture.md');
  expect(resolveLink('docs/a/link', '../../README.md\n')).toBe('README.md');
  expect(resolveLink('link', '../outside')).toBeNull();
  expect(resolveLink('link', '/etc/passwd')).toBeNull();
});

test('names become URL segments, shell words and permalinks safely', () => {
  expect(slugify('  Repos Crud X! ')).toBe('repos-crud-x');
  expect(checkoutCommand('branch', 'feature/slash/x')).toBe('git fetch origin && git switch feature/slash/x');
  expect(checkoutCommand('branch', "it's;rm")).toBe("git fetch origin && git switch 'it'\\''s;rm'");
  expect(checkoutCommand('tag', 'v1.0.0')).toBe('git fetch origin --tags && git checkout tags/v1.0.0');
  expect(webUrl.file({ workspace: 'w', repo: 'r' }, 'abc', 'docs/a #1.md', '3')).toBe(
    'https://bitbucket.org/w/r/src/abc/docs/a%20%231.md#lines-3',
  );
});
