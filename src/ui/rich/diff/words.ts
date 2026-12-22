import { displayText } from '../highlight/text';
import type { DiffHunk, DiffLine } from './parse';

/** [start, end) offsets into the displayed text. */
export type Range = [start: number, end: number];

/** Past these sizes a line-by-line comparison stops helping and starts costing. */
const MAX_BLOCK = 60;
const MAX_LINE = 600;
const MAX_WORDS = 160;

const cache = new WeakMap<DiffHunk, Map<number, Range[] | undefined>>();

/** Which parts of a changed line differ from its counterpart. Undefined when it has none worth comparing. */
export function changedRanges(hunk: DiffHunk, index: number): Range[] | undefined {
  if (hunk.lines[index].kind === 'context') return undefined;
  let known = cache.get(hunk);
  if (!known) cache.set(hunk, (known = new Map()));
  if (!known.has(index)) compareBlock(hunk.lines, index, known);
  return known.get(index);
}

/** Finds the run of changed lines around `index` and pairs its deletions with its additions. */
function compareBlock(lines: DiffLine[], index: number, out: Map<number, Range[] | undefined>) {
  let start = index;
  while (start > 0 && lines[start].kind === 'add' && lines[start - 1].kind === 'add' && index - start <= MAX_BLOCK) start--;
  while (start > 0 && lines[start - 1].kind === 'remove' && index - start <= MAX_BLOCK * 2) start--;
  let middle = start;
  while (middle < lines.length && lines[middle].kind === 'remove' && middle - start <= MAX_BLOCK) middle++;
  let end = middle;
  while (end < lines.length && lines[end].kind === 'add' && end - middle <= MAX_BLOCK) end++;
  if (middle - start > MAX_BLOCK || end - middle > MAX_BLOCK || middle === start || end === middle) {
    out.set(index, undefined);
    return;
  }
  for (let i = start; i < end; i++) out.set(i, undefined);
  for (const [oldIndex, newIndex] of pairLines(lines, start, middle, end)) {
    const [oldRanges, newRanges] = compareLines(lines[oldIndex], lines[newIndex]);
    out.set(oldIndex, oldRanges);
    out.set(newIndex, newRanges);
  }
}

/**
 * Matches deletions with the additions that replaced them, in order. Equal counts pair one to one;
 * otherwise each deletion takes the most similar addition after the previous match.
 */
export function pairLines(lines: DiffLine[], start: number, middle: number, end: number): [number, number][] {
  if (middle - start === end - middle) return Array.from({ length: middle - start }, (_, i) => [start + i, middle + i]);
  const pairs: [number, number][] = [];
  let from = middle;
  for (let i = start; i < middle && from < end; i++) {
    let best = -1;
    let bestScore = 0.5;
    for (let j = from; j < end; j++) {
      const score = similarity(lines[i].text, lines[j].text);
      if (score > bestScore) [best, bestScore] = [j, score];
    }
    if (best >= 0) {
      pairs.push([i, best]);
      from = best + 1;
    }
  }
  return pairs;
}

const splitWords = (text: string) => text.match(/[\p{L}\p{N}_$]+|\s+|[^\p{L}\p{N}_$\s]/gu) ?? [];

/** Share of words two lines have in common, ignoring order. */
function similarity(a: string, b: string): number {
  const wordsA = splitWords(a.slice(0, MAX_LINE)).filter((w) => w.trim());
  const wordsB = splitWords(b.slice(0, MAX_LINE)).filter((w) => w.trim());
  if (!wordsA.length || !wordsB.length) return 0;
  const counts = new Map<string, number>();
  for (const w of wordsA) counts.set(w, (counts.get(w) ?? 0) + 1);
  let common = 0;
  for (const w of wordsB) {
    const left = counts.get(w) ?? 0;
    if (left > 0) {
      common++;
      counts.set(w, left - 1);
    }
  }
  return (2 * common) / (wordsA.length + wordsB.length);
}

export function compareLines(oldLine: DiffLine, newLine: DiffLine): [Range[] | undefined, Range[] | undefined] {
  const a = displayText(oldLine.text);
  const b = displayText(newLine.text);
  if (a === b || a.length > MAX_LINE || b.length > MAX_LINE) return [undefined, undefined];
  const wordsA = splitWords(a);
  const wordsB = splitWords(b);

  let prefix = 0;
  while (prefix < wordsA.length && prefix < wordsB.length && wordsA[prefix] === wordsB[prefix]) prefix++;
  let suffix = 0;
  while (suffix < wordsA.length - prefix && suffix < wordsB.length - prefix && wordsA[wordsA.length - 1 - suffix] === wordsB[wordsB.length - 1 - suffix]) suffix++;

  const changedA = new Set<number>();
  const changedB = new Set<number>();
  const endA = wordsA.length - suffix;
  const endB = wordsB.length - suffix;
  const n = endA - prefix;
  const m = endB - prefix;
  for (let i = prefix; i < endA; i++) changedA.add(i);
  for (let j = prefix; j < endB; j++) changedB.add(j);
  if (n && m && n <= MAX_WORDS && m <= MAX_WORDS) {
    // Longest common subsequence of what's left between the shared start and end.
    const width = m + 1;
    const table = new Uint16Array((n + 1) * width);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        table[i * width + j] =
          wordsA[prefix + i] === wordsB[prefix + j] ? table[(i + 1) * width + j + 1] + 1 : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
      }
    }
    for (let i = 0, j = 0; i < n && j < m; ) {
      if (wordsA[prefix + i] === wordsB[prefix + j]) {
        changedA.delete(prefix + i++);
        changedB.delete(prefix + j++);
      } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) i++;
      else j++;
    }
  }

  // Lines with little in common read better as plain replacements than as confetti.
  const size = (words: string[], set: Set<number>) => words.reduce((sum, w, i) => sum + (set.has(i) && w.trim() ? w.length : 0), 0);
  const visible = (words: string[]) => words.reduce((sum, w) => sum + (w.trim() ? w.length : 0), 0) || 1;
  if (size(wordsA, changedA) / visible(wordsA) > 0.65 && size(wordsB, changedB) / visible(wordsB) > 0.65) return [undefined, undefined];
  return [toRanges(wordsA, changedA), toRanges(wordsB, changedB)];
}

/** Joins neighbouring changed words, and ones separated only by a space. */
function toRanges(words: string[], changed: Set<number>): Range[] {
  const ranges: Range[] = [];
  let offset = 0;
  words.forEach((word, i) => {
    const last = ranges.at(-1);
    const bridges = !changed.has(i) && word === ' ' && last?.[1] === offset && changed.has(i + 1);
    if (changed.has(i) || bridges) {
      if (last?.[1] === offset) last[1] = offset + word.length;
      else ranges.push([offset, offset + word.length]);
    }
    offset += word.length;
  });
  return ranges;
}
