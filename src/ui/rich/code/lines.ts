import { columns, displayText } from '../highlight';

/** Longest stretch of one source line shown in one row. */
export const MAX_ROW = 2_000;
/** Past this a file is shown without colours. */
const MAX_HIGHLIGHT = 1_500_000;

export interface CodeRow {
  /** 0-based source line. */
  line: number;
  /** Set on lines too long for one row, as in minified files: [start, end) within the line. */
  part?: [number, number];
}

export function toRows(code: string): { lines: { text: string }[]; rows: CodeRow[]; highlight: boolean } {
  const source = code.split('\n');
  // The newline that ends a file doesn't start another line.
  if (source.length > 1 && source[source.length - 1] === '') source.pop();
  const lines: { text: string }[] = [];
  const rows: CodeRow[] = [];
  for (let line = 0; line < source.length; line++) {
    let text = source[line];
    if (text.charCodeAt(text.length - 1) === 13) text = text.slice(0, -1);
    lines.push({ text });
    if (text.length <= MAX_ROW) rows.push({ line });
    else for (let start = 0; start < text.length; start += MAX_ROW) rows.push({ line, part: [start, Math.min(text.length, start + MAX_ROW)] });
  }
  return { lines, rows, highlight: code.length <= MAX_HIGHLIGHT };
}

const widths = new WeakMap<object, number>();
/** Columns taken by the widest line. Scans everything, so callers ask only when a sideways drag may start. */
export function widest(lines: readonly { text: string }[]): number {
  let width = widths.get(lines);
  if (width === undefined) {
    width = 0;
    for (const { text } of lines) if (text.length * 4 > width) width = Math.max(width, columns(displayText(text.slice(0, MAX_ROW))));
    widths.set(lines, width);
  }
  return width;
}
