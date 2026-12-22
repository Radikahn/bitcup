import type { Account, Comment, CommitStatus, MergeStrategy, Participant, PullRequestState } from '@/api/models';
import type { ActivityEntry, MergeQueue, PullRequestUpdate, Task } from '@/features/pull-requests/types';
import type { MockDb, MockRepo } from './db';

export interface MockPullRequest {
  repo: MockRepo;
  id: number;
  title: string;
  description: string;
  state: PullRequestState;
  draft: boolean;
  author: string;
  source: string;
  destination: string;
  /** Set once closed; open pull requests follow their branches. */
  frozen?: { source: string; destination: string };
  closeSourceBranch: boolean;
  reviewers: string[];
  verdicts: Map<string, { state: Participant['state']; on: string }>;
  comments: Comment[];
  tasks: Task[];
  events: ActivityEntry[];
  createdOn: string;
  updatedOn: string;
  closedBy?: string;
  closedOn?: string;
  reason?: string;
  mergeCommit?: string;
  queue?: { since: number; strategy: MergeStrategy; message?: string; task: string };
}

/** Which merge checks a repository has turned on, mirroring branch restrictions. */
export interface MergeRules {
  /** Premium workspaces enforce checks; elsewhere they only warn. */
  enforced: boolean;
  approvals?: number;
  noFailedBuilds?: boolean;
  tasksResolved?: boolean;
  noChangesRequested?: boolean;
}

export type PullRequestStore = ReturnType<typeof createState>;
/** Everything the demo knows about pull requests, separate from the routes so the seed can build it. */
export function createState(db: MockDb) {
  const byRepo = new Map<string, MockPullRequest[]>();
  let nextId = 5001;
  return {
    byRepo,
    rules: new Map<string, MergeRules>(),
    queues: new Map<string, MergeQueue>(),
    defaultReviewers: new Map<string, string[]>(),
    /** Build results by commit hash. */
    statuses: new Map<string, CommitStatus[]>(),
    /** Merge tasks by id, for the polling endpoint. */
    mergeTasks: new Map<string, { pr: MockPullRequest; error?: string }>(),
    newId: () => nextId++,
    in: (repo: MockRepo) => byRepo.get(repo.data.full_name) ?? [],
    add(repo: MockRepo, fields: Pick<MockPullRequest, 'title' | 'author' | 'source' | 'destination'> & Partial<MockPullRequest>): MockPullRequest {
      const list = byRepo.get(repo.data.full_name) ?? [];
      const now = fields.createdOn ?? new Date().toISOString();
      const pr: MockPullRequest = {
        repo,
        id: list.length + 1,
        description: '',
        state: 'OPEN',
        draft: false,
        closeSourceBranch: false,
        reviewers: [],
        verdicts: new Map(),
        comments: [],
        tasks: [],
        events: [],
        createdOn: now,
        updatedOn: now,
        ...fields,
      };
      byRepo.set(repo.data.full_name, [...list, pr]);
      pr.events.push({ update: updateEvent(db, pr, pr.author, now, {}, 'OPEN') });
      return pr;
    },
  };
}

export const now = () => new Date().toISOString();
export const headsOf = (pr: MockPullRequest) => {
  const resolve = (ref: string) => pr.repo.git.resolve(ref)?.hash;
  return pr.frozen ?? { source: resolve(pr.source) ?? '', destination: resolve(pr.destination) ?? '' };
};

export function updateEvent(
  db: MockDb,
  pr: MockPullRequest,
  by: string,
  date: string,
  changes: PullRequestUpdate['changes'],
  state: PullRequestState = pr.state,
): PullRequestUpdate {
  const heads = headsOf(pr);
  return {
    state,
    draft: pr.draft,
    date,
    author: db.account(by),
    reason: pr.reason ?? '',
    changes,
    source: { branch: { name: pr.source }, commit: { hash: heads.source.slice(0, 12) } },
    destination: { branch: { name: pr.destination }, commit: { hash: heads.destination.slice(0, 12) } },
  };
}

export function comment(state: { newId(): number }, author: Account, raw: string, extra: Partial<Comment> = {}, on = now()): Comment {
  return {
    type: 'pullrequest_comment',
    id: state.newId(),
    created_on: on,
    updated_on: on,
    content: { raw, markup: 'markdown' },
    user: author,
    deleted: false,
    pending: false,
    ...extra,
  };
}
export function task(state: { newId(): number }, creator: Account, raw: string, on = now(), extra: Partial<Task> = {}): Task {
  return { id: state.newId(), created_on: on, updated_on: on, state: 'UNRESOLVED', content: { raw, markup: 'markdown' }, creator, resolved_on: null, resolved_by: null, ...extra };
}
