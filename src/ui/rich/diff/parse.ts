/**
 * Parser for git's unified diff format, checked against Bitbucket's real output (see
 * __tests__/fixtures/bitbucket.diff). It counts lines from each hunk header instead of guessing
 * from the text, because `--- comment` is a perfectly good deleted line in SQL.
 */
export interface DiffLine {
  kind: 'context' | 'add' | 'remove';
  /** Without the leading marker or the line ending. */
  text: string;
  /** Line number in the old file. */
  from?: number;
  /** Line number in the new file. */
  to?: number;
  /** Ended in CRLF. */
  cr?: boolean;
  /** Last line of a file that doesn't end in a newline. */
  noNewline?: boolean;
}
export interface DiffHunk {
  /** What git prints after the second @@, usually the enclosing function. */
  section: string;
  from: number;
  to: number;
  lines: DiffLine[];
}
export type DiffStatus = 'added' | 'removed' | 'modified' | 'renamed' | 'copied';
export interface DiffFile {
  /** Current path; for deleted files, the path they had. */
  path: string;
  /** Set when it differs from `path`. */
  oldPath?: string;
  status: DiffStatus;
  added: number;
  removed: number;
  hunks: DiffHunk[];
  binary?: boolean;
  /** Set when the file's permissions changed. */
  mode?: { from: string; to: string };
  /** A `git diff --cc` of a merge. Has no old line numbers, since there are several old files. */
  combined?: boolean;
  /** The input stopped in the middle of this file. */
  truncated?: boolean;
}

/** Parses in one go. Use for tests and small inputs; screens go through `parseDiffSteps`. */
export function parseDiff(text: string): DiffFile[] {
  const steps = parseDiffSteps(text);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

const LINES_PER_STEP = 2_000;
const HUNK = /^@@+((?: -\d+(?:,\d+)?)+) \+(\d+)(?:,(\d+))? @@+ ?(.*)$/;

/** Parses a diff, pausing every couple of thousand lines so the caller can yield to the UI. */
export function* parseDiffSteps(text: string): Generator<void, DiffFile[]> {
  const files: DiffFile[] = [];
  let pos = 0;
  let sinceYield = 0;
  let file: DiffFile | undefined;

  /** The current line without its ending. `next` is where the following one starts. */
  let line = '';
  let next = 0;
  let cr = false;
  const read = (): boolean => {
    if (pos >= text.length) return false;
    let end = text.indexOf('\n', pos);
    if (end < 0) end = text.length;
    next = end + 1;
    cr = end > pos && text.charCodeAt(end - 1) === 13;
    line = text.slice(pos, cr ? end - 1 : end);
    return true;
  };
  const start = (init: Partial<DiffFile> = {}) => {
    file = { path: '', status: 'modified', added: 0, removed: 0, hunks: [], ...init };
    files.push(file);
    return file;
  };

  while (read()) {
    if (line.startsWith('diff --git ')) {
      const [oldPath, newPath] = pathsFromGitLine(line.slice(11));
      start({ path: newPath, oldPath });
    } else if (line.startsWith('diff --cc ') || line.startsWith('diff --combined ')) {
      start({ path: unquote(line.slice(line.indexOf(' ', 5) + 1)), combined: true });
    } else if (line.startsWith('--- ') && /^\+\+\+ /.test(text.slice(next, next + 4))) {
      // A plain unified diff has no `diff --git` line, so this is where its files start.
      if (!file || file.hunks.length) file = start();
      const oldPath = pathFromMarker(line.slice(4), 'a/');
      pos = next;
      read();
      const newPath = pathFromMarker(line.slice(4), 'b/');
      if (oldPath === null && newPath !== null) file.status = 'added';
      if (newPath === null && oldPath !== null) file.status = 'removed';
      file.path = newPath ?? oldPath ?? file.path;
      if (oldPath !== null || newPath !== null) file.oldPath = oldPath ?? undefined;
    } else if (file && line.startsWith('@@')) {
      const match = HUNK.exec(line);
      if (match) {
        // Combined diffs list one old range per parent, and prefix lines with one column for each.
        const parents = match[1].trim().split(' ').map((range) => /^-(\d+)(?:,(\d+))?/.exec(range)!);
        const columns = parents.length;
        const oldLeft = parents.map((p) => Number(p[2] ?? 1));
        let newLeft = Number(match[3] ?? 1);
        let from = Number(parents[0][1]);
        let to = Number(match[2]);
        const hunk: DiffHunk = { section: match[4], from, to, lines: [] };
        file.hunks.push(hunk);
        pos = next;
        while (newLeft > 0 || oldLeft.some((n) => n > 0)) {
          if (!read()) {
            file.truncated = true;
            break;
          }
          const first = line.charCodeAt(0);
          // Some tools strip the trailing space that marks an empty context line.
          const isBody = line === '' || first === 32 || first === 43 || first === 45;
          if (!isBody && first !== 92) {
            file.truncated = true;
            break;
          }
          pos = next;
          if (first === 92) {
            markNoNewline(hunk);
            continue;
          }
          const marks = line.slice(0, columns);
          const kind = marks.includes('+') ? 'add' : marks.includes('-') ? 'remove' : 'context';
          const entry: DiffLine = { kind, text: line.slice(columns) };
          if (cr) entry.cr = true;
          if (columns === 1) {
            if (kind !== 'add') {
              entry.from = from++;
              oldLeft[0]--;
            }
          } else {
            for (let i = 0; i < columns; i++) if (marks[i] === '-' || (marks[i] !== '+' && kind !== 'remove')) oldLeft[i]--;
          }
          if (kind !== 'remove') {
            entry.to = to++;
            newLeft--;
          }
          if (kind === 'add') file.added++;
          else if (kind === 'remove') file.removed++;
          hunk.lines.push(entry);
          if (++sinceYield >= LINES_PER_STEP) {
            sinceYield = 0;
            yield;
          }
        }
        continue; // `pos` is already past the hunk
      }
    } else if (line.startsWith('\\')) {
      const hunk = file?.hunks.at(-1);
      if (hunk) markNoNewline(hunk);
    } else if (file) {
      readExtendedHeader(file, line);
    }
    pos = next;
  }

  for (const f of files) if (f.oldPath === f.path || f.status === 'added' || f.status === 'removed') delete f.oldPath;
  return files;
}

function markNoNewline(hunk: DiffHunk) {
  const last = hunk.lines.at(-1);
  if (last) last.noNewline = true;
}

function readExtendedHeader(file: DiffFile, line: string) {
  const value = (prefix: string) => (line.startsWith(prefix) ? line.slice(prefix.length) : undefined);
  const path = value('rename to ') ?? value('copy to ');
  const oldPath = value('rename from ') ?? value('copy from ');
  if (path !== undefined || oldPath !== undefined) {
    file.status = line.startsWith('rename') ? 'renamed' : 'copied';
    if (path !== undefined) file.path = unquote(path);
    else file.oldPath = unquote(oldPath!);
  } else if (line.startsWith('new file mode')) file.status = 'added';
  else if (line.startsWith('deleted file mode')) file.status = 'removed';
  else if (line.startsWith('old mode ')) file.mode = { from: line.slice(9), to: '' };
  else if (line.startsWith('new mode ') && file.mode) file.mode.to = line.slice(9);
  else if (line.startsWith('Binary files ') || line === 'GIT binary patch') file.binary = true;
}

/** `--- a/path`, where names with spaces end in a tab and /dev/null means no file. */
function pathFromMarker(raw: string, prefix: string): string | null {
  const path = unquote(raw.startsWith('"') ? raw.replace(/\t.*$/, '') : raw.replace(/\t[^\t]*$/, ''));
  if (path === '/dev/null') return null;
  return path.startsWith(prefix) ? path.slice(2) : path;
}

/**
 * `a/old b/new`. Unquoted names may contain spaces, so this is ambiguous, but it only matters when
 * nothing else names the file (binary, empty and mode-only changes), and then both are the same.
 */
function pathsFromGitLine(rest: string): [string, string] {
  const strip = (path: string) => path.replace(/^[ab]\//, '');
  const quoted = /^("(?:[^"\\]|\\.)*"|\S+) ("(?:[^"\\]|\\.)*"|\S+)$/.exec(rest);
  if (quoted) return [strip(unquote(quoted[1])), strip(unquote(quoted[2]))];
  const middle = (rest.length - 1) / 2;
  if (rest[middle] === ' ' && strip(rest.slice(0, middle)) === strip(rest.slice(middle + 1))) {
    return [strip(rest.slice(0, middle)), strip(rest.slice(middle + 1))];
  }
  const split = rest.indexOf(' b/');
  return split < 0 ? [strip(rest), strip(rest)] : [strip(rest.slice(0, split)), rest.slice(split + 3)];
}

const ESCAPES: Record<string, string> = { a: '\x07', b: '\b', t: '\t', n: '\n', v: '\v', f: '\f', r: '\r' };

/** Undoes git's C-style quoting, in which non-ASCII names appear as octal UTF-8 bytes. */
function unquote(path: string): string {
  if (!path.startsWith('"') || !path.endsWith('"') || path.length < 2) return path;
  return path
    .slice(1, -1)
    .replace(/(?:\\[0-7]{3})+/g, (octets) => {
      const encoded = octets.replace(/\\([0-7]{3})/g, (_, o: string) => `%${(parseInt(o, 8) & 255).toString(16).padStart(2, '0')}`);
      try {
        return decodeURIComponent(encoded);
      } catch {
        return octets; // not UTF-8: show the escapes, as git does
      }
    })
    .replace(/\\([abtnvfr"\\])/g, (_, c: string) => ESCAPES[c] ?? c);
}
