import type { CommitStatus } from '@/api/models';
import { Pill, type Tone } from './controls';
import type { IconName } from './icon';

const looks: Record<CommitStatus['state'], { label: string; tone: Tone; icon: IconName }> = {
  SUCCESSFUL: { label: 'Passed', tone: 'success', icon: 'check' },
  FAILED: { label: 'Failed', tone: 'danger', icon: 'close' },
  INPROGRESS: { label: 'Running', tone: 'info', icon: 'pipeline' },
  STOPPED: { label: 'Stopped', tone: 'neutral', icon: 'stop' },
};
export function BuildStatusPill({ state }: { state: CommitStatus['state'] }) {
  return <Pill {...looks[state]} />;
}

/** One verdict for many builds: any failure wins, then anything running, then stopped. */
export function overallBuildState(statuses: Pick<CommitStatus, 'state'>[]): CommitStatus['state'] | null {
  const states = new Set(statuses.map((s) => s.state));
  return (['FAILED', 'INPROGRESS', 'STOPPED', 'SUCCESSFUL'] as const).find((s) => states.has(s)) ?? null;
}
