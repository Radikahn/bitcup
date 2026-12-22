import { describeStatus, isStoppable } from '../status';
import type { State } from '../types';

const completed = (result: string): State => ({ name: 'COMPLETED', result: { name: result } });
const inProgress = (stage?: string): State => ({ name: 'IN_PROGRESS', stage: stage ? { name: stage } : undefined });
const pending = (stage?: string): State => ({ name: 'PENDING', stage: stage ? { name: stage } : undefined });

test.each<[State, string, string, string, boolean]>([
  [completed('SUCCESSFUL'), 'Passed', 'success', 'check', false],
  [completed('FAILED'), 'Failed', 'danger', 'close', false],
  [completed('ERROR'), 'Error', 'danger', 'error', false],
  [completed('STOPPED'), 'Stopped', 'neutral', 'stop', false],
  [completed('EXPIRED'), 'Expired', 'neutral', 'history', false],
  [completed('NOT_RUN'), 'Not run', 'neutral', 'requestChanges', false],
  [completed('SOMETHING_NEW'), 'Unknown', 'neutral', 'history', false],
  [{ name: 'COMPLETED' }, 'Unknown', 'neutral', 'history', false],
  [inProgress(), 'Running', 'info', 'pipeline', true],
  [inProgress('RUNNING'), 'Running', 'info', 'pipeline', true],
  [inProgress('PAUSED'), 'Waiting', 'warning', 'pause', false],
  [inProgress('HALTED'), 'Halted', 'warning', 'pause', false],
  [pending(), 'Pending', 'neutral', 'history', true],
  [pending('PAUSED'), 'Waiting', 'warning', 'pause', false],
  [pending('HALTED'), 'Halted', 'warning', 'pause', false],
  [{ name: 'BUILDING' }, 'Running', 'info', 'pipeline', true],
  [{ name: 'MYSTERY' }, 'Unknown', 'neutral', 'history', false],
])('%j reads as %s', (state, label, tone, icon, active) => {
  expect(describeStatus(state)).toMatchObject({ label, tone, icon, active });
});

test('a missing state is unknown rather than a crash', () => {
  expect(describeStatus(undefined).label).toBe('Unknown');
});

test('anything unfinished can be stopped, including a run waiting on someone', () => {
  expect(isStoppable(pending())).toBe(true);
  expect(isStoppable(inProgress('PAUSED'))).toBe(true);
  expect(isStoppable(completed('FAILED'))).toBe(false);
});
