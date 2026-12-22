import type { IconName, Tone } from '@/ui';
import type { State } from './types';

export type StatusKey =
  | 'pending'
  | 'running'
  | 'paused'
  | 'halted'
  | 'passed'
  | 'failed'
  | 'error'
  | 'stopped'
  | 'expired'
  | 'not-run'
  | 'unknown';

export interface Status {
  key: StatusKey;
  label: string;
  tone: Tone;
  icon: IconName;
  /** Will change on its own, so it is worth polling. Waiting on a person is not. */
  active: boolean;
}

const status = (key: StatusKey, label: string, tone: Tone, icon: IconName, active = false): Status => ({ key, label, tone, icon, active });

const PENDING = status('pending', 'Pending', 'neutral', 'history', true);
const RUNNING = status('running', 'Running', 'info', 'pipeline', true);
const PAUSED = status('paused', 'Waiting', 'warning', 'pause');
const HALTED = status('halted', 'Halted', 'warning', 'pause');
const RESULTS: Record<string, Status> = {
  SUCCESSFUL: status('passed', 'Passed', 'success', 'check'),
  FAILED: status('failed', 'Failed', 'danger', 'close'),
  ERROR: status('error', 'Error', 'danger', 'error'),
  STOPPED: status('stopped', 'Stopped', 'neutral', 'stop'),
  EXPIRED: status('expired', 'Expired', 'neutral', 'history'),
  NOT_RUN: status('not-run', 'Not run', 'neutral', 'requestChanges'),
};
const UNKNOWN = status('unknown', 'Unknown', 'neutral', 'history');

/** The one reading of Bitbucket's nested `state.name` / `result.name` / `stage.name`, for pipelines and steps alike. */
export function describeStatus(state: State | null | undefined): Status {
  switch (state?.name) {
    case 'COMPLETED':
      return RESULTS[state.result?.name ?? ''] ?? UNKNOWN;
    case 'IN_PROGRESS':
      return state.stage?.name === 'PAUSED' ? PAUSED : state.stage?.name === 'HALTED' ? HALTED : RUNNING;
    case 'PENDING':
      return state.stage?.name === 'PAUSED' ? PAUSED : state.stage?.name === 'HALTED' ? HALTED : PENDING;
    case 'BUILDING':
      return RUNNING;
    default:
      return UNKNOWN;
  }
}

/** A pipeline that can still be stopped: anything not finished, including one paused on a manual step. */
export const isStoppable = (state: State) => state.name !== 'COMPLETED';
