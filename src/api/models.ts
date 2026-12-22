/**
 * The Bitbucket objects shared across features. Bitbucket's spec marks nearly every
 * field optional; these types record what the API actually always returns, and use `?`
 * or `| null` for what can really be missing. Feature-only shapes live in src/features/<name>.
 * Reference: spec/bitbucket.swagger.json
 */
export interface Link {
  href: string;
  name?: string;
}
export type Links = Record<string, Link | Link[] | undefined>;

export interface Rendered {
  raw: string;
  markup?: 'markdown' | 'creole' | 'plaintext';
  html?: string;
}

/** A person, team or app. Deleted users come back as null, so callers must handle null. */
export interface Account {
  type: 'user' | 'team' | 'app_user' | (string & {});
  uuid: string;
  display_name: string;
  nickname?: string;
  account_id?: string;
  created_on?: string;
  links?: Links;
}

export interface Workspace {
  type: 'workspace' | 'workspace_base';
  uuid: string;
  slug: string;
  name?: string;
  is_private?: boolean;
  links?: Links;
}
export interface WorkspaceAccess {
  administrator: boolean;
  workspace: Workspace;
}

export interface Project {
  type: 'project';
  uuid: string;
  key: string;
  name: string;
  description?: string | null;
  is_private?: boolean;
  created_on?: string;
  updated_on?: string;
  links?: Links;
}

export interface Repository {
  type: 'repository';
  uuid: string;
  /** "workspace/repo_slug": the pair every endpoint is addressed by. */
  full_name: string;
  name: string;
  slug?: string;
  description?: string;
  is_private: boolean;
  language?: string;
  size?: number;
  fork_policy?: 'allow_forks' | 'no_public_forks' | 'no_forks';
  created_on: string;
  updated_on: string;
  /** Null until the first push. */
  mainbranch?: { type: string; name: string } | null;
  parent?: Repository | null;
  project?: Project;
  owner?: Account;
  workspace?: Workspace;
  links?: Links;
}

export interface CommitAuthor {
  raw: string;
  /** Absent when the email isn't linked to a Bitbucket account. */
  user?: Account;
}
export interface Commit {
  type: 'commit';
  hash: string;
  date: string;
  message: string;
  author: CommitAuthor;
  parents?: { hash: string; type?: string }[];
  summary?: Rendered;
  rendered?: { message?: Rendered };
  repository?: Repository;
  participants?: Participant[];
}

export interface Branch {
  type: 'branch' | 'named_branch';
  name: string;
  target: Commit;
  merge_strategies?: MergeStrategy[];
  default_merge_strategy?: MergeStrategy;
}
export interface Tag {
  type: 'tag';
  name: string;
  target: Commit;
  message?: string | null;
  date?: string | null;
  tagger?: CommitAuthor | null;
}

export type MergeStrategy =
  | 'merge_commit'
  | 'squash'
  | 'fast_forward'
  | 'squash_fast_forward'
  | 'rebase_fast_forward'
  | 'rebase_merge';

export interface Participant {
  type: 'participant';
  user: Account;
  role: 'PARTICIPANT' | 'REVIEWER';
  approved: boolean;
  state: 'approved' | 'changes_requested' | null;
  participated_on?: string | null;
}

export type PullRequestState = 'OPEN' | 'MERGED' | 'DECLINED' | 'SUPERSEDED';
export interface PullRequestEndpoint {
  /** Null when the fork was deleted. */
  repository: Repository | null;
  branch: { name: string; merge_strategies?: MergeStrategy[]; default_merge_strategy?: MergeStrategy };
  commit: { hash: string } | null;
}
export interface PullRequest {
  type: 'pullrequest';
  id: number;
  title: string;
  state: PullRequestState;
  draft?: boolean;
  queued?: boolean;
  author: Account | null;
  source: PullRequestEndpoint;
  destination: PullRequestEndpoint;
  summary?: Rendered;
  rendered?: { title?: Rendered; description?: Rendered; reason?: Rendered };
  description?: string;
  reason?: string;
  merge_commit?: { hash: string } | null;
  comment_count: number;
  task_count: number;
  close_source_branch?: boolean;
  closed_by?: Account | null;
  created_on: string;
  updated_on: string;
  /** Only on the single-PR endpoint, or when asked for with `fields=+values.reviewers`. */
  reviewers?: Account[];
  participants?: Participant[];
  links?: Links;
}

export interface Comment {
  type?: string;
  id: number;
  created_on: string;
  updated_on: string;
  content: Rendered;
  user: Account | null;
  deleted?: boolean;
  parent?: { id: number };
  /** `from` is a line in the old file, `to` in the new one; both null means the whole file. */
  inline?: {
    path: string;
    from?: number | null;
    to?: number | null;
    start_from?: number | null;
    start_to?: number | null;
    /** The commented line has changed since. */
    outdated?: boolean;
    /** The lines around the comment when it was written, as a small diff. */
    context_lines?: string;
  };
  resolution?: { user: Account; created_on: string } | null;
  pending?: boolean;
}

export interface DiffStat {
  type: 'diffstat';
  status: 'added' | 'removed' | 'modified' | 'renamed' | (string & {});
  lines_added: number;
  lines_removed: number;
  old: CommitFile | null;
  new: CommitFile | null;
}
export interface CommitFile {
  type: 'commit_file';
  path: string;
  escaped_path?: string;
  size?: number;
  mimetype?: string | null;
  attributes?: string[];
  commit?: { hash: string };
}
export interface CommitDirectory {
  type: 'commit_directory';
  path: string;
  commit?: { hash: string };
}
export type TreeEntry = CommitFile | CommitDirectory;

export interface CommitStatus {
  type: string;
  key: string;
  name?: string;
  description?: string;
  state: 'SUCCESSFUL' | 'FAILED' | 'INPROGRESS' | 'STOPPED';
  url: string;
  refname?: string | null;
  created_on: string;
  updated_on: string;
}

/** Splits "workspace/repo" into the pair used by paths and links. */
export function repoCoords(repo: Pick<Repository, 'full_name'>): { workspace: string; repo: string } {
  const [workspace, slug] = repo.full_name.split('/');
  return { workspace, repo: slug };
}
