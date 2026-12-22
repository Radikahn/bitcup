import { readFileSync } from 'fs';
import { join } from 'path';

import { parseDiff, parseDiffSteps, type DiffFile } from '../diff/parse';
import { changedRanges, compareLines, pairLines } from '../diff/words';

const brief = (f: DiffFile) =>
  [f.status, f.oldPath ? `${f.oldPath} > ${f.path}` : f.path, `+${f.added}`, `-${f.removed}`, `${f.hunks.length}h`, f.binary && 'binary', f.truncated && 'truncated', f.combined && 'combined']
    .filter(Boolean)
    .join(' ');
const lines = (f: DiffFile, hunk = 0) => f.hunks[hunk].lines.map((l) => `${l.from ?? ''}:${l.to ?? ''}:${l.kind === 'add' ? '+' : l.kind === 'remove' ? '-' : ' '}${l.text}`);

describe('Bitbucket output', () => {
  // Fetched from the real API: one commit touching every awkward kind of file.
  const files = parseDiff(readFileSync(join(__dirname, 'fixtures/bitbucket.diff'), 'utf8'));
  const file = (path: string) => files.find((f) => f.path === path)!;

  test('finds every file with its status and counts', () => {
    expect(files.map(brief)).toEqual([
      'modified crlf.txt +2 -2 1h',
      'modified dashes.sql +0 -2 1h',
      'renamed docs/ren.txt > docs/renamed file.txt +1 -1 1h',
      'added empty.txt +0 -0 0h',
      'removed gone.txt +0 -2 1h',
      'modified img.png +0 -0 0h binary',
      'modified latin1.txt +1 -1 1h',
      'added new.bin +0 -0 0h binary',
      'modified noeol.txt +1 -1 1h',
      'renamed run.sh > pure/run.sh +0 -0 0h',
      'modified sp ace/fi le.txt +1 -1 1h',
      'modified src/a.ts +2 -2 2h',
      'modified tab\tname.txt +1 -1 1h',
      'modified unicode/café %22q%22.txt +1 -1 1h',
    ]);
  });
  test('deleted lines that look like file headers stay lines', () => {
    expect(lines(file('dashes.sql'))).toEqual(['1::--- comment', '2::-++ plus', '3:1: keep']);
  });
  test('numbers lines on both sides, across hunks', () => {
    expect(lines(file('src/a.ts'), 1)).toEqual(['13:13: // g', '14:14: // h', '15:15: // i', '16::-export const last = 1;', ':16:+export const last = 2;']);
    expect(file('src/a.ts').hunks[1].section).toBe('export function b() {');
  });
  test('notes missing final newlines and CRLF endings', () => {
    expect(file('noeol.txt').hunks[0].lines.map((l) => l.noNewline)).toEqual([true, true]);
    expect(file('crlf.txt').hunks[0].lines.map((l) => [l.text, !!l.cr])).toEqual([
      ['one', true], ['two', true], ['three', true], ['two changed', true], ['three', false],
    ]);
  });
});

describe('other git output', () => {
  test('mode changes, copies and binary patches', () => {
    const files = parseDiff(
      [
        'diff --git a/run.sh b/run.sh', 'old mode 100644', 'new mode 100755',
        'diff --git a/a b.txt b/a b.txt', 'old mode 100644', 'new mode 100755',
        'diff --git a/x.txt b/y.txt', 'similarity index 100%', 'copy from x.txt', 'copy to y.txt',
        'diff --git a/i.bin b/i.bin', 'index 1..2 100644', 'GIT binary patch', 'literal 4', 'LcmZQzWMT#Y01f~L', '', 'literal 0', 'HcmV?d00001', '',
      ].join('\n'),
    );
    expect(files.map(brief)).toEqual(['modified run.sh +0 -0 0h', 'modified a b.txt +0 -0 0h', 'copied x.txt > y.txt +0 -0 0h', 'modified i.bin +0 -0 0h binary']);
    expect(files[0].mode).toEqual({ from: '100644', to: '100755' });
  });

  test('a rename whose names contain " b/"', () => {
    const [file] = parseDiff('diff --git a/a b/c b/d b/e\nsimilarity index 100%\nrename from a b/c\nrename to d b/e\n');
    expect(brief(file)).toBe('renamed a b/c > d b/e +0 -0 0h');
  });

  test('plain unified diffs without git headers', () => {
    const files = parseDiff('--- old.txt\t2026-01-01\n+++ new.txt\t2026-01-02\n@@ -1 +1 @@\n-a\n+b\n--- /dev/null\n+++ b/c.txt\n@@ -0,0 +1 @@\n+c\n');
    expect(files.map(brief)).toEqual(['modified old.txt > new.txt +1 -1 1h', 'added c.txt +1 -0 1h']);
  });

  test('entirely CRLF input', () => {
    const [file] = parseDiff('diff --git a/a b/a\r\n--- a/a\r\n+++ b/a\r\n@@ -1 +1 @@\r\n-x\r\n+y\r\n');
    expect(brief(file)).toBe('modified a +1 -1 1h');
    expect(lines(file)).toEqual(['1::-x', ':1:+y']);
  });

  test('context lines whose trailing space was stripped', () => {
    const [file] = parseDiff('--- a/a\n+++ b/a\n@@ -1,3 +1,3 @@\n a\n\n-b\n+c\n');
    expect(lines(file)).toEqual(['1:1: a', '2:2: ', '3::-b', ':3:+c']);
    expect(file.truncated).toBeUndefined();
  });

  test('combined merge diffs show the result without old line numbers', () => {
    const [file] = parseDiff(
      ['diff --cc a.txt', 'index 1,2..3', '--- a/a.txt', '+++ b/a.txt', '@@@ -1,3 -1,3 +1,3 @@@ fn', '  a', '- X', ' -Y', '++Z', '  c', 'diff --git a/b b/b', '--- a/b', '+++ b/b', '@@ -1 +1 @@', '-1', '+2'].join('\n'),
    );
    expect(brief(file)).toBe('modified a.txt +1 -2 1h combined');
    expect(lines(file)).toEqual([':1: a', '::-X', '::-Y', ':2:+Z', ':3: c']);
  });

  test('truncated input keeps what arrived and says so', () => {
    const whole = 'diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1,3 +1,3 @@\n a\n-b\n+c\n d\n';
    expect(parseDiff(whole)[0].truncated).toBeUndefined();
    const [file] = parseDiff(whole.slice(0, -4));
    expect(file.truncated).toBe(true);
    expect(lines(file)).toEqual(['1:1: a', '2::-b', ':2:+c'].slice(0, file.hunks[0].lines.length));
    // Any prefix at all must parse.
    for (let i = 0; i <= whole.length; i++) expect(() => parseDiff(whole.slice(0, i))).not.toThrow();
  });

  test('a hunk cut short by the next file does not swallow it', () => {
    const files = parseDiff('diff --git a/a b/a\n--- a/a\n+++ b/a\n@@ -1,9 +1,9 @@\n a\ndiff --git a/b b/b\n--- a/b\n+++ b/b\n@@ -1 +1 @@\n-1\n+2\n');
    expect(files.map(brief)).toEqual(['modified a +0 -0 1h truncated', 'modified b +1 -1 1h']);
  });

  test('empty and meaningless input', () => {
    expect(parseDiff('')).toEqual([]);
    expect(parseDiff('hello\nworld\n@@ -1 +1 @@\n')).toEqual([]);
  });

  test('big diffs are parsed in steps', () => {
    const body = Array.from({ length: 9_000 }, (_, i) => `+line ${i}`).join('\n');
    const steps = parseDiffSteps(`diff --git a/a b/a\n--- /dev/null\n+++ b/a\n@@ -0,0 +1,9000 @@\n${body}\n`);
    let count = 0;
    while (!steps.next().done) count++;
    expect(count).toBe(4);
  });
});

describe('word-level changes', () => {
  const line = (text: string, kind: 'add' | 'remove' = 'add') => ({ kind, text });
  const marked = (text: string, ranges?: [number, number][]) => ranges?.map(([a, b]) => text.slice(a, b));
  const compare = (a: string, b: string) => {
    const [x, y] = compareLines(line(a, 'remove'), line(b));
    return [marked(a, x), marked(b, y)];
  };

  test('marks only what changed', () => {
    expect(compare('const total = sum(a, b);', 'const total = sum(a, b, c);')).toEqual([[], [', c']]);
    expect(compare('  return 1;', '  return 10;')).toEqual([['1'], ['10']]);
    expect(compare('let first name = 1;', 'let last title = 1;')).toEqual([['first name'], ['last title']]);
  });
  test('leaves rewritten lines alone', () => {
    expect(compare('import a from "b";', 'while (true) { x++ }')).toEqual([undefined, undefined]);
  });
  test('pairs uneven blocks by similarity', () => {
    const block = [line('const a = load(x);', 'remove'), line('// a new comment'), line('const a = load(x, y);')];
    expect(pairLines(block, 0, 1, 3)).toEqual([[0, 2]]);
  });
  test('finds the block from any line in it', () => {
    const [file] = parseDiff('--- a/a\n+++ b/a\n@@ -1,3 +1,3 @@\n x\n-foo(1)\n+foo(2)\n y\n');
    expect([0, 1, 2, 3].map((i) => changedRanges(file.hunks[0], i))).toEqual([undefined, [[4, 5]], [[4, 5]], undefined]);
  });
});
