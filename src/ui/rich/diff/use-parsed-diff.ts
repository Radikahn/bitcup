import { useEffect, useState } from 'react';

import { parseDiffSteps, type DiffFile } from './parse';

const SLICE_MS = 12;

/**
 * Parses without holding the JS thread for longer than a frame. Small diffs are ready on first
 * render; when `diff` changes, the previous files stay until the new ones are ready.
 */
export function useParsedDiff(diff: string): DiffFile[] | undefined {
  const [state, setState] = useState(() => {
    // One slice is enough to finish most diffs.
    const files = advance(parseDiffSteps(diff));
    return files && { diff, files };
  });
  const current = state?.diff === diff;
  useEffect(() => {
    if (current) return;
    const steps = parseDiffSteps(diff);
    let timer: ReturnType<typeof setTimeout>;
    const run = () => {
      const files = advance(steps);
      if (files) setState({ diff, files });
      else timer = setTimeout(run, 0);
    };
    timer = setTimeout(run, 0);
    return () => clearTimeout(timer);
  }, [diff, current]);
  return state?.files;
}

function advance(steps: Generator<void, DiffFile[]>): DiffFile[] | undefined {
  const deadline = Date.now() + SLICE_MS;
  do {
    const step = steps.next();
    if (step.done) return step.value;
  } while (Date.now() < deadline);
  return undefined;
}
