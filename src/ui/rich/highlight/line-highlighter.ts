import { displayText } from './text';
import { INITIAL, tokenizeLine, type CompiledGrammar, type Token } from './tokenizer';

export interface SourceLine {
  text: string;
  kind?: 'context' | 'add' | 'remove';
}

/** Up to this many lines are caught up during render; it takes a few milliseconds at most. */
const SYNC_LINES = 200;
const SLICE_MS = 6;
/** Past this the file is only coloured on a best guess: the scan would cost more than it's worth. */
const MAX_LINES = 60_000;

/**
 * Colours any line of a file or hunk on demand. A line's colours depend on state from the lines
 * above it (is this inside a comment?). Near the known region that state is computed immediately;
 * further away the line is coloured as if it stood alone while the gap is closed in the background,
 * and lines are told if the guess turns out wrong.
 *
 * In a diff, old and new versions of a file interleave, so each keeps its own state.
 */
export class LineHighlighter {
  private readonly oldStates: string[] = [INITIAL];
  private readonly newStates: string[] = [INITIAL];
  private readonly listeners = new Set<() => void>();
  private target = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly grammar: CompiledGrammar | undefined,
    private readonly lines: readonly SourceLine[],
  ) {}

  /** The state line `index` starts in, or a guess. Stable between notifications, as React requires. */
  stateAt = (index: number): string => {
    if (!this.grammar) return INITIAL;
    const known = this.newStates.length - 1;
    if (index > known) {
      if (index - known <= SYNC_LINES) this.advance(index);
      else return INITIAL;
    }
    return (this.lines[index]?.kind === 'remove' ? this.oldStates : this.newStates)[index];
  };

  /** `text` must be the display text of the line. */
  tokens(text: string, state: string): Token[] {
    return this.grammar ? tokenizeLine(this.grammar, text, state).tokens : [];
  }

  /** Calls back when states above `index` that were guessed become known. */
  subscribe(index: number, listener: () => void): () => void {
    if (!this.grammar || index < this.newStates.length || index > MAX_LINES) return () => {};
    this.listeners.add(listener);
    this.target = Math.max(this.target, index);
    this.schedule();
    return () => {
      this.listeners.delete(listener);
      if (!this.listeners.size) {
        clearTimeout(this.timer);
        this.timer = undefined;
        this.target = 0;
      }
    };
  }

  private schedule() {
    this.timer ??= setTimeout(() => {
      this.timer = undefined;
      const deadline = Date.now() + SLICE_MS;
      while (this.newStates.length <= this.target && Date.now() < deadline) this.advance(Math.min(this.target, this.newStates.length + 49));
      this.listeners.forEach((notify) => notify());
      if (this.listeners.size && this.newStates.length <= this.target) this.schedule();
    }, 0);
  }

  private advance(index: number) {
    for (let i = this.newStates.length - 1; i < index; i++) {
      const line = this.lines[i];
      let before = this.oldStates[i];
      let after = this.newStates[i];
      if (line) {
        const text = displayText(line.text);
        const same = before === after;
        if (line.kind !== 'add') before = tokenizeLine(this.grammar!, text, before).state;
        if (line.kind !== 'remove') after = same && line.kind !== 'add' ? before : tokenizeLine(this.grammar!, text, after).state;
      }
      this.oldStates.push(before);
      this.newStates.push(after);
    }
  }
}
