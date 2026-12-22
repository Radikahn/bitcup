import type { Comment } from '@/api/models';
import { plural } from '@/lib/format';
import { toThreads } from '../comment-thread';
import type { DiffFile, DiffHunk, DiffLine } from './parse';
import { pairLines } from './words';

/** One list row. `i`, `left` and `right` index into the hunk's lines. */
export type DiffRow =
  | { type: 'file'; key: string; file: DiffFile; comments: number }
  | { type: 'hunk'; key: string; file: DiffFile; hunk: DiffHunk; gap: boolean }
  | { type: 'line'; key: string; file: DiffFile; hunk: DiffHunk; i: number }
  | { type: 'pair'; key: string; file: DiffFile; hunk: DiffHunk; left?: number; right?: number }
  | { type: 'note'; key: string; text: string; expand?: string }
  | { type: 'thread'; key: string; thread: Comment[]; note?: string; context?: DiffLine[] }
  | { type: 'orphans'; key: string };

/** Files longer than this start collapsed. */
const HUGE = 1_000;
const GENERATED =
  /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|bun\.lockb?|pnpm-lock\.yaml|composer\.lock|gemfile\.lock|podfile\.lock|cargo\.lock|poetry\.lock|pipfile\.lock|uv\.lock|go\.sum|flake\.lock|packages\.lock\.json|package\.resolved|\.terraform\.lock\.hcl)$|\.(min\.(js|css|mjs)|map|snap|pb\.go|g\.dart|freezed\.dart|generated\.\w+|designer\.cs)$|_pb2(_grpc)?\.py$|(^|\/)(node_modules|vendor|third_party|__generated__)\//i;

export const lineCount = (file: DiffFile) => file.hunks.reduce((sum, h) => sum + h.lines.length, 0);

/** Why a file starts collapsed, or undefined when it starts open. */
export function collapseReason(file: DiffFile): string | undefined {
  const count = lineCount(file);
  if (count === 0) return undefined;
  if (GENERATED.test(file.path)) return `Generated file, ${plural(count, 'line')}`;
  if (count > HUGE) return `Large change, ${plural(count, 'line')}`;
  if (file.hunks.some((h) => h.lines.some((l) => l.text.length > 5_000))) return 'Minified file';
  return undefined;
}

export interface RowOptions {
  comments?: Comment[];
  isCollapsed: (file: DiffFile) => boolean;
  sideBySide: boolean;
}

export function buildRows(files: DiffFile[], { comments = [], isCollapsed, sideBySide }: RowOptions): DiffRow[] {
  const threads = new Map<string, Comment[][]>();
  const general = comments.length ? toThreads(comments).filter((t) => t[0].inline) : [];
  for (const thread of general) {
    const { path } = thread[0].inline!;
    threads.set(path, [...(threads.get(path) ?? []), thread]);
  }

  const rows: DiffRow[] = [];
  const current = new Set(files.map((f) => f.path));
  const paths = new Map<string, number>();
  files.forEach((file) => {
    // The same path can appear twice in concatenated diffs, and keys must stay unique.
    const seen = paths.get(file.path) ?? 0;
    paths.set(file.path, seen + 1);
    const id = seen ? `${file.path}#${seen}` : file.path;
    // Comments follow a renamed file, unless another file has its old name: a copy's original, or a new one.
    const names = file.oldPath && file.status !== 'copied' && !current.has(file.oldPath) ? [file.path, file.oldPath] : [file.path];
    const own = names.flatMap((name) => threads.get(name) ?? []);
    for (const name of names) threads.delete(name);
    addFile(rows, file, id, own, isCollapsed(file), sideBySide);
  });

  const orphans = [...threads.values()].flat();
  if (orphans.length) {
    rows.push({ type: 'orphans', key: 'orphans' });
    for (const thread of orphans) rows.push(threadRow(thread, `In ${thread[0].inline!.path}`));
  }
  return rows;
}

function addFile(rows: DiffRow[], file: DiffFile, id: string, threads: Comment[][], collapsed: boolean, sideBySide: boolean) {
  const count = threads.reduce((sum, t) => sum + t.filter((c) => !c.deleted).length, 0);
  rows.push({ type: 'file', key: `file:${id}`, file, comments: count });
  if (collapsed) {
    const reason = collapseReason(file);
    if (reason) rows.push({ type: 'note', key: `more:${id}`, text: reason, expand: file.path });
    return;
  }

  const unplaced = new Set(threads);
  const byOld = new Map<number, Comment[][]>();
  const byNew = new Map<number, Comment[][]>();
  for (const thread of threads) {
    const { from, to, outdated } = thread[0].inline!;
    if (from == null && to == null) {
      rows.push(threadRow(thread, 'On the whole file'));
      unplaced.delete(thread);
    } else if (!outdated) {
      // An outdated comment keeps its old line number, which is some other line by now.
      const [map, line] = to != null ? [byNew, to] : [byOld, from!];
      map.set(line, [...(map.get(line) ?? []), thread]);
    }
  }
  const place = (line: DiffLine | undefined, side?: 'old' | 'new') => {
    if (!line || !threads.length) return;
    const found = [
      ...((side !== 'new' && line.from !== undefined && byOld.get(line.from)) || []),
      ...((side !== 'old' && line.to !== undefined && byNew.get(line.to)) || []),
    ];
    for (const thread of found) {
      if (!unplaced.delete(thread)) continue;
      const { start_from, start_to, from, to } = thread[0].inline!;
      const [start, end] = to != null ? [start_to, to] : [start_from, from];
      rows.push(threadRow(thread, start != null && start !== end ? `Lines ${start} to ${end}` : undefined));
    }
  };

  file.hunks.forEach((hunk, h) => {
    if (h > 0 || hunk.from > 1 || hunk.to > 1) rows.push({ type: 'hunk', key: `hunk:${id}:${h}`, file, hunk, gap: h > 0 });
    if (sideBySide) {
      for (const [left, right] of toPairs(hunk.lines)) {
        rows.push({ type: 'pair', key: `${id}:${h}:${left ?? '-'}:${right ?? '-'}`, file, hunk, left, right });
        const l = left === undefined ? undefined : hunk.lines[left];
        if (left === right) place(l);
        else {
          place(l, 'old');
          place(right === undefined ? undefined : hunk.lines[right], 'new');
        }
      }
    } else {
      for (let i = 0; i < hunk.lines.length; i++) {
        rows.push({ type: 'line', key: `${id}:${h}:${i}`, file, hunk, i });
        place(hunk.lines[i]);
      }
    }
  });
  const note = emptyNote(file);
  if (note) rows.push({ type: 'note', key: `note:${id}`, text: note });

  for (const thread of unplaced) {
    const { from, to, outdated, context_lines } = thread[0].inline!;
    const line = to ?? from;
    rows.push(threadRow(thread, outdated ? `On an earlier version of line ${line}` : `On line ${line}, which isn't part of this diff`, context_lines));
  }
}

const threadRow = (thread: Comment[], note?: string, context?: string): DiffRow => ({
  type: 'thread',
  key: `thread:${thread[0].id}`,
  thread,
  note,
  context: context ? contextLines(context) : undefined,
});

/** Bitbucket keeps the lines a comment was written about, so they can be shown once they're gone. */
function contextLines(snippet: string): DiffLine[] | undefined {
  const lines = snippet
    .split('\n')
    .filter((l) => /^[ +-]/.test(l) && !/^(---|\+\+\+) /.test(l))
    .map((l): DiffLine => ({ kind: l[0] === '+' ? 'add' : l[0] === '-' ? 'remove' : 'context', text: l.slice(1).replace(/\r$/, '') }));
  return lines.length ? lines.slice(0, 6) : undefined;
}

/** Explains files that have nothing (more) to show. */
function emptyNote(file: DiffFile): string | undefined {
  const notes: string[] = [];
  if (file.binary) notes.push("Binary file, can't be shown here");
  if (file.mode) notes.push(`Permissions changed from ${file.mode.from} to ${file.mode.to}`);
  if (file.truncated) notes.push('The rest of this change was cut off');
  if (!notes.length && !file.hunks.length) {
    if (file.oldPath) notes.push(file.status === 'copied' ? 'Copied without changes' : 'Renamed without changes');
    else notes.push(file.status === 'added' ? 'Empty file' : file.status === 'removed' ? 'Empty file removed' : 'No changes to show');
  }
  return notes.join('. ') || undefined;
}

/** Lines up both sides: context with itself, deletions with the additions that replaced them. */
export function toPairs(lines: DiffLine[]): [left?: number, right?: number][] {
  const pairs: [number?, number?][] = [];
  for (let i = 0; i < lines.length; ) {
    if (lines[i].kind === 'context') {
      pairs.push([i, i]);
      i++;
      continue;
    }
    const start = i;
    while (lines[i]?.kind === 'remove') i++;
    const middle = i;
    while (lines[i]?.kind === 'add') i++;
    const matched = middle - start <= 60 && i - middle <= 60 ? pairLines(lines, start, middle, i) : [];
    // Without similar lines to anchor on, fill both columns from the top.
    if (!matched.length) {
      for (let k = 0; k < Math.max(middle - start, i - middle); k++) pairs.push([start + k < middle ? start + k : undefined, middle + k < i ? middle + k : undefined]);
      continue;
    }
    let left = start;
    let right = middle;
    for (const [l, r] of [...matched, [middle, i]]) {
      while (left < l && right < r) pairs.push([left++, right++]);
      while (left < l) pairs.push([left++, undefined]);
      while (right < r) pairs.push([undefined, right++]);
      if (l < middle && r < i) pairs.push([left++, right++]);
    }
  }
  return pairs;
}
