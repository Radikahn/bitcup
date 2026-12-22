/**
 * A line-at-a-time tokenizer. Highlighting libraries such as highlight.js work on whole files, which
 * means colouring line 15,000 costs 14,999 lines first and a diff hunk can't be coloured at all
 * without its file. Here everything a line needs from earlier ones is a short state string, so
 * lists can colour exactly the lines on screen.
 */
export type TokenKind = 'comment' | 'string' | 'number' | 'keyword' | 'type' | 'function' | 'tag' | 'attribute';
export interface Token {
  start: number;
  end: number;
  kind: TokenKind;
}

/**
 * [regex source, kind, action]. Kind 'word' looks the match up in `words`; null leaves it plain.
 * Action '>name' enters a mode, '<' leaves the current one, '=name' swaps it.
 * Sources must not contain capturing groups.
 */
export type Rule = [source: string, kind: TokenKind | 'word' | null, action?: string];
export interface Mode {
  rules: Rule[];
  /** Colour of anything the rules don't match, e.g. the inside of a block comment. */
  rest?: TokenKind;
  /** Leave this mode at the end of the line. */
  oneLine?: boolean;
}
export interface Grammar {
  /** Must include `root`. */
  modes: Record<string, Mode>;
  words?: Partial<Record<TokenKind, string>>;
  ignoreCase?: boolean;
  /** Colour Capitalised words as types and `name(` as functions. */
  guess?: boolean;
}

interface CompiledMode {
  regex: RegExp;
  rules: Rule[];
  rest?: TokenKind;
  oneLine?: boolean;
}
export interface CompiledGrammar {
  modes: Record<string, CompiledMode>;
  words: Map<string, TokenKind>;
  ignoreCase: boolean;
  guess: boolean;
}

export function compile(grammar: Grammar): CompiledGrammar {
  const words = new Map<string, TokenKind>();
  for (const [kind, list] of Object.entries(grammar.words ?? {})) for (const w of list.split(/\s+/)) if (w) words.set(w, kind as TokenKind);
  const modes: CompiledGrammar['modes'] = {};
  for (const [name, mode] of Object.entries(grammar.modes)) {
    modes[name] = { ...mode, regex: new RegExp(mode.rules.map(([source]) => `(${source})`).join('|'), grammar.ignoreCase ? 'gi' : 'g') };
  }
  return { modes, words, ignoreCase: !!grammar.ignoreCase, guess: !!grammar.guess };
}

/** State at the top of a file. States are mode names joined by '/', innermost last. */
export const INITIAL = 'root';
/** Lines longer than this are minified or data: colouring them is slow and helps nobody. */
const MAX_LINE = 2_000;
const MAX_DEPTH = 24;

export function tokenizeLine(grammar: CompiledGrammar, line: string, state: string): { tokens: Token[]; state: string } {
  const tokens: Token[] = [];
  if (line.length > MAX_LINE) return { tokens, state };
  const stack = state.split('/');
  let mode = grammar.modes[stack[stack.length - 1]];
  let pos = 0;

  const push = (start: number, end: number, kind: TokenKind | undefined | null) => {
    if (!kind || end <= start) return;
    const last = tokens[tokens.length - 1];
    if (last && last.kind === kind && last.end === start) last.end = end;
    else tokens.push({ start, end, kind });
  };

  while (pos < line.length) {
    mode.regex.lastIndex = pos;
    const match = mode.regex.exec(line);
    if (!match) break;
    push(pos, match.index, mode.rest);
    const text = match[0];
    const end = match.index + text.length;
    let index = 1;
    while (match[index] === undefined) index++;
    const [, kind, action] = mode.rules[index - 1];
    push(match.index, end, kind === 'word' ? classify(grammar, text, line, end) : kind);
    if (action) {
      if (action === '<') {
        if (stack.length > 1) stack.pop();
      } else {
        if (action[0] === '=') stack.pop();
        if (stack.length < MAX_DEPTH) stack.push(action.slice(1));
      }
      mode = grammar.modes[stack[stack.length - 1]];
    }
    // A rule that matches nothing (a lookahead that only changes mode) must not stall the loop.
    pos = end;
    if (text.length === 0 && !action) pos++;
  }
  if (pos < line.length) push(pos, line.length, mode.rest);
  while (stack.length > 1 && grammar.modes[stack[stack.length - 1]].oneLine) stack.pop();
  return { tokens, state: stack.join('/') };
}

function classify(grammar: CompiledGrammar, word: string, line: string, end: number): TokenKind | undefined {
  const known = grammar.words.get(grammar.ignoreCase ? word.toLowerCase() : word);
  if (known) return known;
  if (!grammar.guess) return undefined;
  let next = end;
  while (line.charCodeAt(next) === 32) next++;
  if (line.charCodeAt(next) === 40) return 'function';
  const first = word.charCodeAt(0);
  return first >= 65 && first <= 90 && word.length > 1 && word !== word.toUpperCase() ? 'type' : undefined;
}
