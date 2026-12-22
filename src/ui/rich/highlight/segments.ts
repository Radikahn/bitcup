import type { Token, TokenKind } from './tokenizer';

/** A run of text with one appearance. */
export interface Segment {
  text: string;
  kind?: TokenKind;
  /** Part of a word-level change. */
  strong?: boolean;
}

/** Overlays changed ranges on syntax tokens. Fewest possible runs: each one becomes a native span. */
export function toSegments(text: string, tokens: readonly Token[], changed: readonly [number, number][] = []): Segment[] {
  const segments: Segment[] = [];
  const add = (start: number, end: number, kind: TokenKind | undefined, strong: boolean) => {
    if (end <= start) return;
    const last = segments[segments.length - 1];
    if (last && last.kind === kind && !!last.strong === strong) last.text += text.slice(start, end);
    else segments.push({ text: text.slice(start, end), kind, ...(strong ? { strong } : {}) });
  };
  let c = 0;
  const addSplit = (start: number, end: number, kind?: TokenKind) => {
    let pos = start;
    while (pos < end) {
      while (c < changed.length && changed[c][1] <= pos) c++;
      const range = changed[c];
      if (!range || range[0] >= end) return add(pos, end, kind, false);
      if (range[0] > pos) add(pos, range[0], kind, false);
      const from = Math.max(pos, range[0]);
      const to = Math.min(end, range[1]);
      add(from, to, kind, true);
      pos = to;
    }
  };
  let pos = 0;
  for (const token of tokens) {
    if (token.start >= text.length) break;
    addSplit(pos, token.start);
    addSplit(token.start, Math.min(token.end, text.length), token.kind);
    pos = token.end;
  }
  addSplit(pos, text.length);
  return segments;
}
