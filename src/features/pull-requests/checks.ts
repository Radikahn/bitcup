import { plural } from '@/lib/format';
import type { MergeCheck } from './types';

export interface ExplainedCheck {
  title: string;
  detail?: string;
  /** Where the reader can do something about it. */
  fix?: 'conflicts' | 'tasks' | 'builds' | 'ready' | 'queue';
  outcome: 'blocking' | 'warning' | 'waiting' | 'passed';
}

/** `{ minimum_approvals: 2 }` → 2, whatever the field is called. */
const number = (values: Record<string, unknown>, ...names: string[]): number | undefined => {
  const value = names.map((n) => values[n]).find((v) => typeof v === 'number');
  return value as number | undefined;
};

const STATES: Record<string, string> = {
  DRAFT: 'This is still a draft',
  MERGED: 'Already merged',
  DECLINED: 'This pull request was declined',
  SUPERSEDED: 'Replaced by another pull request',
};

type Wording = Pick<ExplainedCheck, 'title' | 'detail' | 'fix'>;

function standard(kind: string, passed: boolean, requirement: Record<string, unknown>, observed: Record<string, unknown>): Wording {
  switch (kind) {
    case 'minimum_approvals':
    case 'minimum_default_reviewer_approvals': {
      const byDefault = kind !== 'minimum_approvals';
      const needed = number(requirement, kind) ?? 1;
      const got = number(observed, byDefault ? 'default_reviewer_approval_count' : 'approval_count') ?? 0;
      const who = byDefault ? ' from default reviewers' : '';
      return passed
        ? { title: `${plural(got, 'approval')}${who}` }
        : { title: `Needs ${plural(needed - got, `${got ? 'more ' : ''}approval`)}${who}`, detail: `${got} of ${needed} so far.` };
    }
    case 'minimum_successful_builds': {
      const needed = number(requirement, kind) ?? 1;
      const got = number(observed, 'successful_build_count') ?? 0;
      return passed ? { title: `${plural(got, 'build')} passed` } : { title: `Needs ${plural(needed, 'passing build')}`, detail: `${got} passed so far.`, fix: 'builds' };
    }
    case 'failed_builds': {
      const count = number(observed, 'failed_build_count') ?? 0;
      return passed ? { title: 'No failed builds' } : { title: count ? `${plural(count, 'build')} failed` : 'A build failed', detail: 'Every build on the latest commit has to pass.', fix: 'builds' };
    }
    case 'in_progress_builds': {
      const count = number(observed, 'in_progress_build_count') ?? 0;
      return passed ? { title: 'No builds running' } : { title: `${plural(count, 'build')} still running`, detail: 'Wait for builds to finish.', fix: 'builds' };
    }
    case 'resolved_tasks': {
      const count = number(observed, 'unresolved_task_count') ?? 0;
      return passed ? { title: 'All tasks are done' } : { title: `${plural(count, 'task')} left to do`, detail: 'Every task has to be completed.', fix: 'tasks' };
    }
    case 'no_changes_requested':
      return passed ? { title: 'Nobody has requested changes' } : { title: 'A reviewer requested changes', detail: 'They need to approve or withdraw the request.' };
    case 'maximum_commits_behind': {
      const allowed = number(requirement, kind) ?? 0;
      const behind = number(observed, 'counted_behind') ?? 0;
      if (passed) return { title: 'Up to date with the destination branch' };
      // Bitbucket stops counting early, and then reports 0.
      const howFar = observed.behind_truncated || !behind ? 'too far' : plural(behind, 'commit');
      return { title: `The source branch is ${howFar} behind`, detail: allowed ? `At most ${plural(allowed, 'commit')} allowed. Merge the destination branch into it.` : 'Merge the destination branch into it first.' };
    }
    default: {
      const name = kind.replace(/_/g, ' ');
      return { title: name.charAt(0).toUpperCase() + name.slice(1), detail: passed ? undefined : 'This merge check has not passed.' };
    }
  }
}

function wording(check: MergeCheck): Wording {
  const passed = check.status === 'PASSED';
  switch (check.type) {
    case 'pullrequest_state_check':
      if (passed) return { title: 'Open and ready' };
      if (check.state === 'OPEN') return { title: 'Already being merged', detail: 'It is in the merge queue or a merge is running.', fix: 'queue' };
      return { title: STATES[check.state] ?? 'Not open for merging', ...(check.state === 'DRAFT' ? { detail: 'Mark it as ready to merge it.', fix: 'ready' as const } : {}) };
    case 'current_user_permission_check':
      return passed ? { title: 'You can merge into this branch' } : { title: "You can't merge into this branch", detail: 'You need write access, and permission from any restrictions on the branch.' };
    case 'git_mergeability_check':
      if (passed) return { title: 'No conflicts' };
      if (check.reason === 'conflicts') return { title: 'Conflicts with the destination branch', detail: 'Resolve them on the source branch, then push.', fix: 'conflicts' };
      return { title: "These branches can't be merged", detail: 'One of them may be missing or have an unrelated history.' };
    case 'standard_merge_check':
      return standard(check.check?.kind ?? 'merge_check', passed, check.requirement ?? {}, check.observed ?? {});
    case 'merge_queue_check': {
      const { name, state } = check.merge_queue;
      if (check.queued) return { title: `In the ${name} merge queue`, fix: 'queue' };
      if (!check.blocking) return { title: `Merges through the ${name} queue` };
      return { title: `The ${name} merge queue is ${state === 'DRAINING' ? 'finishing up' : 'closed'}`, detail: 'It is not accepting pull requests right now. Try again later.' };
    }
    case 'custom_pre_merge_check':
    case 'custom_on_merge_check':
      return { title: check.check?.name ?? 'Custom merge check', detail: check.message ?? (check.type === 'custom_on_merge_check' && check.status === 'PENDING' ? 'Runs when you merge.' : undefined) };
    default:
      return { title: 'Merge check' };
  }
}

/** Puts one of Bitbucket's merge checks into plain words. */
export function explainCheck(check: MergeCheck): ExplainedCheck {
  const words = wording(check);
  if (check.status === 'PASSED' || check.status === 'SKIPPED') return { ...words, fix: undefined, outcome: 'passed' };
  if (check.status === 'UNKNOWN') {
    const subject = check.type === 'git_mergeability_check' ? 'Conflicts' : words.title;
    return {
      title: check.type === 'git_mergeability_check' ? "Couldn't check for conflicts" : `${subject}: not known`,
      detail: 'Bitbucket could not work this out. Refresh to try again.',
      outcome: check.blocking ? 'blocking' : 'warning',
    };
  }
  if (check.status === 'PENDING') return { ...words, detail: words.detail ?? 'Still running.', outcome: check.blocking ? 'blocking' : 'waiting' };
  return { ...words, outcome: check.blocking ? 'blocking' : 'warning' };
}

const SCENARIOS: Record<string, string> = {
  content: 'Both branches changed the same lines.',
  binary: 'Both branches changed this binary file.',
  delete_modify: 'Deleted on the source branch, changed on the destination.',
  modify_delete: 'Changed on the source branch, deleted on the destination.',
  rename: 'Renamed differently on each branch.',
  add_rename: 'Added on one branch where the other renamed a file.',
  rename_add: 'Added on one branch where the other renamed a file.',
  delete_rename: 'Deleted on one branch and renamed on the other.',
  rename_delete: 'Deleted on one branch and renamed on the other.',
  mode: 'File permissions differ.',
  flags: 'File permissions differ.',
  type: 'The file type differs, for example a file and a link.',
  symlink: 'The link points somewhere different on each branch.',
  directory_file: 'A folder on one branch is a file on the other.',
  file_directory: 'A folder on one branch is a file on the other.',
  subrepo: 'The submodule points to different commits.',
};
export const explainConflict = (scenario: string | undefined, message?: string) => SCENARIOS[scenario ?? ''] ?? message ?? 'Both branches changed this file.';
