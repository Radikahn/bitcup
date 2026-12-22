/**
 * A tiny in-memory git: enough for the demo server to serve real trees, histories,
 * merge bases and unified diffs, so edits, commits and merges behave consistently.
 */
export type Tree = Record<string, string>;
export interface MockCommit {
  hash: string;
  parents: string[];
  message: string;
  author: string; // username in the demo directory
  date: string;
  tree: Tree;
}
export interface FileChange {
  path: string;
  oldPath: string;
  status: 'added' | 'removed' | 'modified';
  added: number;
  removed: number;
  patch: string;
}

/** Deterministic, so a repository gets the same hashes every time it is seeded. */
function hashOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  let out = '';
  while (out.length < 40) {
    h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0;
    h = (h ^ (h >>> 15)) >>> 0;
    out += h.toString(16).padStart(8, '0');
  }
  return out.slice(0, 40);
}

export class MockGit {
  commits = new Map<string, MockCommit>();
  branches = new Map<string, string>();
  tags = new Map<string, { hash: string; message?: string; date: string }>();

  constructor(private readonly name: string) {}

  /** `changes` maps path to new contents, or null to delete. */
  commit(
    branch: string,
    changes: Record<string, string | null>,
    meta: { message: string; author: string; date: string; mergeParent?: string },
  ): MockCommit {
    const parent = this.branches.get(branch);
    const tree: Tree = { ...(parent ? this.commits.get(parent)!.tree : {}) };
    for (const [path, content] of Object.entries(changes)) {
      if (content === null) delete tree[path];
      else tree[path] = content;
    }
    const commit: MockCommit = {
      hash: hashOf(`${this.name}#${this.commits.size}`),
      parents: [parent, meta.mergeParent].filter((p): p is string => !!p),
      message: meta.message,
      author: meta.author,
      date: meta.date,
      tree,
    };
    this.commits.set(commit.hash, commit);
    this.branches.set(branch, commit.hash);
    return commit;
  }

  createBranch(name: string, from: string): MockCommit | undefined {
    const commit = this.resolve(from);
    if (commit) this.branches.set(name, commit.hash);
    return commit;
  }

  /** Branch, tag, full hash or unique short hash. */
  resolve(ref: string): MockCommit | undefined {
    const hash = this.branches.get(ref) ?? this.tags.get(ref)?.hash ?? ref;
    if (this.commits.has(hash)) return this.commits.get(hash);
    if (hash.length < 7) return undefined;
    return [...this.commits.values()].find((c) => c.hash.startsWith(hash));
  }

  private ancestors(hash: string): Set<string> {
    const seen = new Set<string>();
    const queue = [hash];
    while (queue.length) {
      const h = queue.pop()!;
      if (seen.has(h)) continue;
      seen.add(h);
      queue.push(...(this.commits.get(h)?.parents ?? []));
    }
    return seen;
  }

  /** Newest first. `exclude` drops commits reachable from another ref (a PR's own commits). */
  log(ref: string, exclude?: string): MockCommit[] {
    const start = this.resolve(ref);
    if (!start) return [];
    const excluded = exclude ? this.ancestors(this.resolve(exclude)?.hash ?? '') : new Set<string>();
    return [...this.ancestors(start.hash)]
      .filter((h) => !excluded.has(h))
      .map((h) => this.commits.get(h)!)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  mergeBase(a: string, b: string): MockCommit | undefined {
    const ofB = this.ancestors(this.resolve(b)?.hash ?? '');
    return this.log(a).find((c) => ofB.has(c.hash));
  }

  diffTrees(before: Tree, after: Tree): FileChange[] {
    return [...new Set([...Object.keys(before), ...Object.keys(after)])]
      .sort()
      .filter((p) => before[p] !== after[p])
      .map((p) => diffFile(p, before[p], after[p]));
  }
  commitDiff(hash: string): FileChange[] {
    const commit = this.resolve(hash);
    if (!commit) return [];
    return this.diffTrees(commit.parents[0] ? this.commits.get(commit.parents[0])!.tree : {}, commit.tree);
  }
  /** What a pull request shows: source against its merge base with destination. */
  branchDiff(source: string, destination: string): FileChange[] {
    const head = this.resolve(source);
    const base = this.mergeBase(source, destination);
    return head ? this.diffTrees(base?.tree ?? {}, head.tree) : [];
  }
}

function toLines(text: string | undefined): string[] {
  if (!text) return [];
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function diffFile(path: string, before: string | undefined, after: string | undefined): FileChange {
  const a = toLines(before);
  const b = toLines(after);
  // Longest common subsequence; demo files are small.
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const ops: { op: ' ' | '-' | '+'; text: string; a: number; b: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) ops.push({ op: ' ', text: a[i], a: i++, b: j++ });
    else if (i < a.length && (j >= b.length || lcs[i + 1][j] >= lcs[i][j + 1])) ops.push({ op: '-', text: a[i], a: i++, b: j });
    else ops.push({ op: '+', text: b[j], a: i, b: j++ });
  }

  const CONTEXT = 3;
  const hunks: string[] = [];
  let k = 0;
  while (k < ops.length) {
    while (k < ops.length && ops[k].op === ' ') k++;
    if (k >= ops.length) break;
    const start = Math.max(0, k - CONTEXT);
    let end = k;
    for (let m = k; m < ops.length && m <= end + CONTEXT * 2; m++) if (ops[m].op !== ' ') end = m;
    const slice = ops.slice(start, Math.min(ops.length, end + CONTEXT + 1));
    const oldCount = slice.filter((o) => o.op !== '+').length;
    const newCount = slice.filter((o) => o.op !== '-').length;
    const oldStart = oldCount ? slice[0].a + 1 : slice[0].a;
    const newStart = newCount ? slice[0].b + 1 : slice[0].b;
    hunks.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`, ...slice.map((o) => o.op + o.text));
    k = end + CONTEXT + 1;
  }

  const status = before === undefined ? 'added' : after === undefined ? 'removed' : 'modified';
  const header = [
    `diff --git a/${path} b/${path}`,
    ...(status === 'added' ? ['new file mode 100644'] : status === 'removed' ? ['deleted file mode 100644'] : []),
    'index 0000001..0000002 100644',
    `--- ${status === 'added' ? '/dev/null' : `a/${path}`}`,
    `+++ ${status === 'removed' ? '/dev/null' : `b/${path}`}`,
  ];
  return {
    path,
    oldPath: path,
    status,
    added: ops.filter((o) => o.op === '+').length,
    removed: ops.filter((o) => o.op === '-').length,
    patch: [...header, ...hunks].join('\n') + '\n',
  };
}
