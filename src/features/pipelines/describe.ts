/** How a pipeline or step reads in words. */
import { duration, shortHash } from '@/lib/format';
import type { Pipeline, Step, Target } from './types';

const sentence = (value: string) => {
  const words = value.replace(/[_-]+/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

const SELECTORS: Record<string, string> = {
  custom: 'Custom',
  'pull-requests': 'Pull requests',
  branches: 'Branch',
  tags: 'Tag',
  bookmarks: 'Bookmark',
};

export function refLabel(target: Target): string {
  if (target.type === 'pipeline_pullrequest_target') return `${target.source} → ${target.destination}`;
  return target.ref_name ?? (target.commit ? shortHash(target.commit.hash) : 'Unknown ref');
}

export function refKind(target: Target): string {
  if (target.type === 'pipeline_pullrequest_target') return `Pull request #${target.pullrequest?.id}`;
  if (target.ref_type === 'tag') return 'Tag';
  if (target.ref_type) return 'Branch';
  return 'Commit';
}

/** Which definition in bitbucket-pipelines.yml ran, when it wasn't simply the default one. */
export function definitionLabel({ selector }: Target): string | null {
  if (!selector || selector.type === 'default') return null;
  return `${SELECTORS[selector.type] ?? sentence(selector.type)}: ${selector.pattern ?? ''}`;
}

export function triggerLabel(pipeline: Pick<Pipeline, 'trigger'>): string {
  const name = pipeline.trigger?.name;
  return name ? sentence(name) : 'Unknown';
}

/** Seconds a pipeline or step has taken, counting up while it runs. Null before it starts. */
export function elapsedSeconds(item: Pipeline | Step, now = Date.now()): number | null {
  if (item.state.name === 'COMPLETED' && item.duration_in_seconds !== undefined) return item.duration_in_seconds;
  const start = item.type === 'pipeline_step' ? item.started_on : item.created_on;
  if (!start) return null;
  if (item.completed_on) return (Date.parse(item.completed_on) - Date.parse(start)) / 1000;
  // A paused pipeline isn't taking time, it's waiting: the figure Bitbucket has is the useful one.
  if (item.state.stage?.name === 'PAUSED') return item.duration_in_seconds ?? null;
  return Math.max(0, (now - Date.parse(start)) / 1000);
}

export function elapsed(item: Pipeline | Step): string {
  const seconds = elapsedSeconds(item);
  return seconds === null ? '' : duration(seconds);
}
