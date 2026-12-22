/**
 * A log that grows. Chunks can stop mid-line or mid-character, so the unfinished line is kept
 * raw and parsed again when the rest of it arrives.
 */
import type { Command } from '../types';
import { parseAnsiLine, type AnsiStyle, type Span } from './ansi';

export type SectionName = 'setup' | 'script' | 'teardown';

export interface LogLine {
  spans: Span[];
  text: string;
  /** Set on the first line of the script or teardown part. */
  starts?: SectionName;
}

export interface LogState {
  lines: LogLine[];
  /** Raw text after the last newline. */
  pending: string;
  style: AnsiStyle;
  section: SectionName;
}

export const emptyLog: LogState = { lines: [], pending: '', style: {}, section: 'setup' };

export interface StepCommands {
  script_commands?: Command[];
  teardown_commands?: Command[];
}

const echoed = (commands: Command[] | undefined) =>
  new Set((commands ?? []).map((c) => `+ ${(c.command ?? c.name ?? '').split('\n', 1)[0]}`));

/** What Pipelines prints once your script is over. The log itself has no section markers. */
const TEARDOWN = /^(Searching for (test report )?files|Searching for artifacts|Assembling contents of|Uploading artifact|Cache ".*": (Uploading|Skipping)|Skipping cache upload|Finished scanning for test reports)/;

export function appendToLog(state: LogState, chunk: string, commands: StepCommands = {}): LogState {
  if (!chunk) return state;
  const script = echoed(commands.script_commands);
  const teardown = echoed(commands.teardown_commands);
  const raw = (state.pending + chunk).split('\n');
  const pending = raw.pop()!;
  let { style, section } = state;

  const added = raw.map((source): LogLine => {
    const parsed = parseAnsiLine(source.endsWith('\r') ? source.slice(0, -1) : source, style);
    style = parsed.style;
    const starts =
      section === 'setup' && script.has(parsed.text)
        ? 'script'
        : section === 'script' && (teardown.has(parsed.text) || TEARDOWN.test(parsed.text))
          ? 'teardown'
          : undefined;
    section = starts ?? section;
    return { spans: parsed.spans, text: parsed.text, starts };
  });

  return { lines: added.length ? state.lines.concat(added) : state.lines, pending, style, section };
}

/** Every line to show, including the one still being written. */
export function logLines({ lines, pending, style }: LogState): LogLine[] {
  if (!pending) return lines;
  const { spans, text } = parseAnsiLine(pending, style);
  return lines.concat({ spans, text });
}

export const logText = (lines: LogLine[]) => lines.map((l) => l.text).join('\n');
