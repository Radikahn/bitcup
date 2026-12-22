import type { Account, Comment, Participant, PullRequest, PullRequestEndpoint, Rendered } from '@/api/models';

/** Where a pull request lives. */
export interface PullRequestRef {
  workspace: string;
  repo: string;
  id: number;
}

export interface Task {
  id: number;
  created_on: string;
  updated_on: string;
  state: 'RESOLVED' | 'UNRESOLVED';
  content: Rendered;
  creator: Account | null;
  resolved_on?: string | null;
  resolved_by?: Account | null;
  /** Set when the task was made from a comment. */
  comment?: { id: number };
}

export interface FileConflict {
  type?: string;
  path?: string;
  scenario?: string;
  message?: string;
}

type CheckBase = {
  /** UNKNOWN means Bitbucket couldn't evaluate the check, not that it passed. */
  status: 'PASSED' | 'FAILED' | 'PENDING' | 'SKIPPED' | 'UNKNOWN';
  required: boolean;
  /** Only this decides whether merging is prevented. A failed check may be advisory. */
  blocking: boolean;
};
export interface MergeQueue {
  uuid: string;
  name: string;
  state: 'ACTIVE' | 'DRAINING' | 'INACTIVE' | 'UNKNOWN' | (string & {});
}
export type MergeCheck = CheckBase &
  (
    | { type: 'pullrequest_state_check'; state: string }
    | { type: 'current_user_permission_check' }
    | { type: 'git_mergeability_check'; reason?: 'clean' | 'conflicts' | 'merge_impossible' }
    | {
        type: 'standard_merge_check';
        check: { kind: string };
        requirement: Record<string, unknown>;
        observed: Record<string, unknown>;
      }
    | { type: 'custom_pre_merge_check' | 'custom_on_merge_check'; check: { id?: string; name?: string }; message?: string }
    | { type: 'merge_queue_check'; queued: boolean; merge_queue: MergeQueue }
  );

export interface QueueEntry {
  status: 'QUEUED' | 'PROCESSING' | 'AWAITING_MERGE' | 'MERGE_IN_PROGRESS' | 'REMOVING' | 'UNKNOWN';
  /** One-based position. */
  rank?: number;
  queued_on?: string;
}

/** `changes` is empty when the source or destination moved, and on the entries written at creation. */
export interface PullRequestUpdate {
  state: PullRequest['state'];
  draft?: boolean;
  date: string;
  author: Account | null;
  reason?: string;
  changes?: {
    status?: { old: string; new: string };
    title?: { old: string; new: string };
    description?: { old: string; new: string };
    draft?: { old: boolean; new: boolean };
    reviewers?: { added?: Account[]; removed?: Account[] };
    destination?: unknown;
  };
  source?: Pick<PullRequestEndpoint, 'commit' | 'branch'>;
  destination?: Pick<PullRequestEndpoint, 'commit' | 'branch'>;
}
interface Verdict {
  date: string;
  user: Account | null;
}
/** Each entry has exactly one of these. Withdrawn approvals and deleted comments disappear from the log. */
export interface ActivityEntry {
  update?: PullRequestUpdate;
  approval?: Verdict;
  changes_requested?: Verdict;
  /** For line comments `inline` is `{}`: the path is only in the comments endpoint. */
  comment?: Comment;
}

export type ReviewVerdict = Exclude<Participant['state'], null>;
