import type { Comment } from '@/api/models';
import { parseDiff } from '../diff/parse';
import { buildRows, collapseReason, type DiffRow } from '../diff/rows';

const DIFF = `diff --git a/a.ts b/a.ts
--- a/a.ts
+++ b/a.ts
@@ -10,4 +10,5 @@
 ten
-old
+new
+extra
 twelve
 thirteen
diff --git a/b.lock b/yarn.lock
similarity index 90%
rename from b.lock
rename to yarn.lock
--- a/b.lock
+++ b/yarn.lock
@@ -1 +1 @@
-x
+y
`;

let id = 0;
const comment = (inline: Comment['inline'], extra: Partial<Comment> = {}): Comment => ({
  id: ++id,
  user: null,
  content: { raw: 'Hi' },
  created_on: new Date(id * 1000).toISOString(),
  updated_on: new Date(id * 1000).toISOString(),
  inline,
  ...extra,
});
const rowsFor = (comments: Comment[], options: { sideBySide?: boolean; collapsed?: boolean } = {}) =>
  buildRows(parseDiff(DIFF), { comments, isCollapsed: () => !!options.collapsed, sideBySide: !!options.sideBySide });
/** What comes right before a thread, and the note on it. */
const placement = (rows: DiffRow[], c: Comment) => {
  const at = rows.findIndex((r) => r.type === 'thread' && r.thread[0].id === c.id);
  const before = rows[at - 1];
  const row = rows[at];
  return {
    after: before?.type === 'line' ? before.hunk.lines[before.i].text : before?.type === 'pair' ? before.hunk.lines[(before.right ?? before.left)!].text : before?.type,
    note: row?.type === 'thread' ? row.note : 'missing',
  };
};

describe('comment placement', () => {
  test.each([false, true])('puts comments under their lines (side by side: %s)', (sideBySide) => {
    const removed = comment({ path: 'a.ts', from: 11, to: null });
    const added = comment({ path: 'a.ts', from: null, to: 12 });
    // The API gives both numbers for a line that didn't change.
    const unchanged = comment({ path: 'a.ts', from: 12, to: 13 });
    const rows = rowsFor([removed, added, unchanged], { sideBySide });
    expect(placement(rows, removed).after).toBe(sideBySide ? 'new' : 'old');
    expect(placement(rows, added)).toEqual({ after: 'extra', note: undefined });
    expect(placement(rows, unchanged)).toEqual({ after: 'twelve', note: undefined });
    expect(rows.filter((r) => r.type === 'thread')).toHaveLength(3);
  });

  test('keeps comments that have no line to go under', () => {
    const wholeFile = comment({ path: 'a.ts', from: null, to: null });
    const far = comment({ path: 'a.ts', from: null, to: 90, context_lines: '@@ -1 +1 @@\n context\n+gone' });
    const outdated = comment({ path: 'a.ts', from: null, to: 91, outdated: true });
    const elsewhere = comment({ path: 'removed.ts', from: null, to: 1 });
    const oldName = comment({ path: 'b.lock', from: 1, to: null });
    const rows = rowsFor([wholeFile, far, outdated, elsewhere, oldName]);
    expect(placement(rows, wholeFile)).toEqual({ after: 'file', note: 'On the whole file' });
    expect(placement(rows, far).note).toBe("On line 90, which isn't part of this diff");
    expect(placement(rows, outdated).note).toBe('On an earlier version of line 91');
    expect(placement(rows, elsewhere)).toEqual({ after: 'orphans', note: 'In removed.ts' });
    expect(placement(rows, oldName)).toEqual({ after: 'x', note: undefined });
    const context = rows.find((r) => r.type === 'thread' && r.thread[0] === far);
    expect(context).toMatchObject({ context: [{ kind: 'context', text: 'context' }, { kind: 'add', text: 'gone' }] });
  });

  test('never puts an outdated comment on the line that has its number now', () => {
    const outdated = comment({ path: 'a.ts', from: null, to: 12, outdated: true, context_lines: ' ten\n+gone' });
    for (const sideBySide of [false, true]) {
      const rows = rowsFor([outdated], { sideBySide });
      expect(placement(rows, outdated)).toEqual({ after: 'thirteen', note: 'On an earlier version of line 12' });
      expect(rows.find((r) => r.type === 'thread')).toMatchObject({ context: [{ text: 'ten' }, { text: 'gone' }] });
    }
  });

  test("does not give a file's comments to its copy, or to what was renamed away from its name", () => {
    const git = (from: string, to: string, how: 'rename' | 'copy') =>
      `diff --git a/${from} b/${to}\nsimilarity index 90%\n${how} from ${from}\n${how} to ${to}\n--- a/${from}\n+++ b/${to}\n@@ -1 +1 @@\n-old\n+${to}\n`;
    const replaced = 'diff --git a/z.ts b/z.ts\n--- a/z.ts\n+++ b/z.ts\n@@ -1 +1 @@\n-old\n+z.ts\n';
    for (const how of ['rename', 'copy'] as const) {
      const c = comment({ path: 'z.ts', from: null, to: 1 });
      const rows = buildRows(parseDiff(git('z.ts', 'a.ts', how) + replaced), { comments: [c], isCollapsed: () => false, sideBySide: false });
      expect(placement(rows, c)).toEqual({ after: 'z.ts', note: undefined });
    }
  });

  test('keeps replies with their root and leaves out deleted threads', () => {
    const root = comment({ path: 'a.ts', from: null, to: 12 }, { deleted: true });
    const reply = comment({ path: 'a.ts', from: null, to: 12 }, { parent: { id: root.id } });
    const gone = comment({ path: 'a.ts', from: null, to: 12 }, { deleted: true });
    const threads = rowsFor([reply, gone, root]).flatMap((r) => (r.type === 'thread' ? [r.thread.map((c) => c.id)] : []));
    expect(threads).toEqual([[root.id, reply.id]]);
  });
});

test('side by side lines up both files', () => {
  const pairs = rowsFor([], { sideBySide: true }).flatMap((r) =>
    r.type === 'pair' && r.file.path === 'a.ts' ? [[r.left, r.right].map((i) => (i === undefined ? null : r.hunk.lines[i].text))] : [],
  );
  expect(pairs).toEqual([['ten', 'ten'], ['old', 'new'], [null, 'extra'], ['twelve', 'twelve'], ['thirteen', 'thirteen']]);
});

test('row keys are unique even when a file appears twice', () => {
  const twice = buildRows(parseDiff(DIFF + DIFF), { isCollapsed: () => false, sideBySide: false });
  expect(new Set(twice.map((r) => r.key)).size).toBe(twice.length);
});

test('generated, huge and minified files start collapsed', () => {
  const [code, lock] = parseDiff(DIFF);
  expect(collapseReason(code)).toBeUndefined();
  expect(collapseReason(lock)).toBe('Generated file, 2 lines');
  const added = (path: string, lines: string[]) => parseDiff(`diff --git a/${path} b/${path}\n--- /dev/null\n+++ b/${path}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join('\n')}\n`)[0];
  expect(collapseReason(added('big.ts', Array(1_001).fill('x')))).toMatch(/^Large change/);
  expect(collapseReason(added('app.js', ['x'.repeat(6_000)]))).toBe('Minified file');
  expect(rowsFor([], { collapsed: true }).map((r) => r.type)).toEqual(['file', 'file', 'note']);
});
