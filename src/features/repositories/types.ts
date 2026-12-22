import type { Account, Commit, Links } from '@/api/models';

export interface Download {
  type?: string;
  name: string;
  size: number;
  downloads: number;
  created_on: string;
  user: Account | null;
  links?: Links;
}

export interface FileHistoryEntry {
  type: 'commit_file';
  /** The file's path at that commit, which differs from today's after a rename. */
  path: string;
  commit: Commit;
}

export type RefKind = 'branch' | 'tag' | 'commit';
export interface ResolvedRef {
  /** What the reader chose: a branch or tag name, or a hash. */
  name: string;
  hash: string;
  kind: RefKind;
}
