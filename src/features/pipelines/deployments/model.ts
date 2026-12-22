import { timeAgo, shortHash } from '@/lib/format';
import type { Deployment, Environment, State } from '../types';

export const TIERS = ['Test', 'Staging', 'Production'] as const;

const tierRank = (e: Environment) => {
  const rank = TIERS.indexOf(e.environment_type?.name as (typeof TIERS)[number]);
  return rank === -1 ? TIERS.length : rank;
};
export const tierOf = (e: Environment) => TIERS[tierRank(e)] ?? 'Other';

/** Test first, production last, each in the order set on Bitbucket. */
export const byTier = (environments: Environment[]) =>
  [...environments].sort((a, b) => tierRank(a) - tierRank(b) || (a.rank ?? 0) - (b.rank ?? 0));

/** A deployment's state in the same terms as a pipeline's, so they read alike. */
export function deploymentState({ state }: Deployment): State {
  if (state?.name === 'COMPLETED') return { name: 'COMPLETED', result: { name: state.status?.name ?? '' } };
  if (state?.name === 'IN_PROGRESS') return { name: 'IN_PROGRESS' };
  // UNDEPLOYED: queued behind a manual step or another deployment.
  return { name: 'PENDING', stage: { name: 'PAUSED' } };
}

export const commitOf = (d: Deployment) => d.release?.commit?.hash ?? d.deployable?.commit?.hash;

export function pipelineOf(d: Deployment): string | undefined {
  const direct = d.deployable?.pipeline?.uuid ?? d.release?.pipeline?.uuid;
  if (direct) return direct;
  // Otherwise only the web link to the run says which it was.
  const match = /results\/((?:\{|%7B)[0-9a-f-]+(?:\}|%7D))/i.exec(d.release?.url ?? '');
  return match ? decodeURIComponent(match[1]) : undefined;
}

export const startedAt = (d: Deployment) => d.state?.started_on ?? d.release?.created_on ?? d.last_update_time;

export const newestFirst = (deployments: Deployment[]) =>
  [...deployments].sort((a, b) => (startedAt(b) ?? '').localeCompare(startedAt(a) ?? ''));

/** What is running there now: the latest one that succeeded. */
export const currentDeployment = (deployments: Deployment[]) =>
  newestFirst(deployments).find((d) => d.state?.status?.name === 'SUCCESSFUL');

export function versionLine(d: Deployment): string {
  const commit = commitOf(d);
  return [d.release?.name ?? d.deployable?.name, commit && shortHash(commit), timeAgo(d.state?.completed_on ?? startedAt(d))]
    .filter(Boolean)
    .join(' · ');
}
