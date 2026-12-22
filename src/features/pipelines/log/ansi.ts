/**
 * Enough of ANSI to show build logs: SGR colours and weight, `\r` progress rewrites,
 * and every other escape sequence removed. Colours are reduced to the eight basic ones,
 * which the viewer can draw with contrast that holds up in light and dark.
 */
export type AnsiColor = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

export interface AnsiStyle {
  fg?: AnsiColor;
  bg?: AnsiColor;
  bold?: boolean;
  dim?: boolean;
  underline?: boolean;
}
export interface Span extends AnsiStyle {
  text: string;
}

// CSI (ESC [ … letter), OSC (ESC ] … BEL or ESC \), then any other escape (`tput sgr0` sends ESC ( B).
const ESCAPE = /\x1b(?:\[([0-?]*)[ -/]*([@-~])|\][^\x07\x1b]*(?:\x07|\x1b\\)?|[ -/]*[0-~])|\r|[\x00-\x08\x0b\x0c\x0e-\x1b]/g;

function nearest(r: number, g: number, b: number): AnsiColor {
  const max = Math.max(r, g, b);
  if (max - Math.min(r, g, b) < 60) return max > 127 ? 7 : 0;
  const has = (channel: number) => (channel > max * 0.6 ? 1 : 0);
  return (has(r) | (has(g) << 1) | (has(b) << 2)) as AnsiColor;
}

function from256(n: number): AnsiColor {
  if (n < 16) return (n % 8) as AnsiColor;
  if (n >= 232) return n > 243 ? 7 : 0;
  const i = n - 16;
  const level = (v: number) => (v ? 55 + v * 40 : 0);
  return nearest(level(Math.floor(i / 36)), level(Math.floor(i / 6) % 6), level(i % 6));
}

/** Applies one `ESC[…m` sequence's parameters to a style. */
export function applySgr(style: AnsiStyle, params: string): AnsiStyle {
  const codes = params.split(/[;:]/).map((p) => Number(p || 0));
  let next = { ...style };
  for (let i = 0; i < codes.length; i++) {
    const code = codes[i];
    if (code === 0) next = {};
    else if (code === 1) next.bold = true;
    else if (code === 2) next.dim = true;
    else if (code === 4) next.underline = true;
    else if (code === 22) next.bold = next.dim = undefined;
    else if (code === 24) next.underline = undefined;
    else if (code >= 30 && code <= 37) next.fg = (code - 30) as AnsiColor;
    else if (code >= 90 && code <= 97) next.fg = (code - 90) as AnsiColor;
    else if (code >= 40 && code <= 47) next.bg = (code - 40) as AnsiColor;
    else if (code >= 100 && code <= 107) next.bg = (code - 100) as AnsiColor;
    else if (code === 39) next.fg = undefined;
    else if (code === 49) next.bg = undefined;
    else if (code === 38 || code === 48) {
      const key = code === 38 ? 'fg' : 'bg';
      if (codes[i + 1] === 5) {
        next[key] = from256(codes[i + 2] ?? 0);
        i += 2;
      } else if (codes[i + 1] === 2) {
        next[key] = nearest(codes[i + 2] ?? 0, codes[i + 3] ?? 0, codes[i + 4] ?? 0);
        i += 4;
      }
    }
  }
  return next;
}

export interface ParsedLine {
  spans: Span[];
  /** The visible characters, for searching and copying. */
  text: string;
  /** Colour can be left on across lines, so it is handed to the next one. */
  style: AnsiStyle;
}

export function parseAnsiLine(raw: string, initial: AnsiStyle = {}): ParsedLine {
  let style = initial;
  let spans: Span[] = [];
  let from = 0;
  // A carriage return only wipes the line if something is written after it.
  let rewind = false;

  const take = (to: number) => {
    if (to <= from) return;
    if (rewind) spans = [];
    rewind = false;
    spans.push({ ...style, text: raw.slice(from, to) });
  };

  ESCAPE.lastIndex = 0;
  for (let match = ESCAPE.exec(raw); match; match = ESCAPE.exec(raw)) {
    take(match.index);
    from = ESCAPE.lastIndex;
    if (match[0] === '\r') rewind = true;
    else if (match[2] === 'm') style = applySgr(style, match[1]);
  }
  take(raw.length);

  return { spans, text: spans.map((s) => s.text).join(''), style };
}
