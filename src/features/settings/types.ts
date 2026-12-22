import type { Account } from '@/api/models';

export type Permission = 'read' | 'write' | 'create-repo' | 'admin' | 'none';

export interface Group {
  /** A UUID on the real API, which is what the permission endpoints expect. */
  slug: string;
  name?: string;
}

export interface PermissionEntry {
  permission: Permission;
  user?: Account;
  group?: Group;
}

export interface DefaultReviewer {
  reviewer_type: 'repository' | 'project' | (string & {});
  user: Account;
}

export interface Webhook {
  uuid: string;
  url: string;
  description?: string;
  active: boolean;
  events: string[];
  /** The secret itself is never returned. */
  secret_set?: boolean;
}

export interface HookEvent {
  event: string;
  label: string;
  category: string;
  description?: string;
}

export interface AccessKey {
  id: number;
  key: string;
  label?: string;
  comment?: string;
  created_on?: string;
  /** What the spec calls `created_on`. */
  added_on?: string;
  last_used?: string | null;
}

export interface SshKey {
  uuid: string;
  key: string;
  label?: string;
  comment?: string;
  created_on?: string;
  last_used?: string | null;
  expires_on?: string | null;
  /** SHA-256, without the "SHA256:" prefix. */
  fingerprint?: string;
}

export interface GpgKey {
  fingerprint: string;
  key_id?: string;
  name?: string;
  created_on?: string;
  added_on?: string;
  last_used?: string | null;
  expires_on?: string | null;
}

/** True means the repository takes that setting from its project. */
export interface OverrideSettings {
  branching_model: boolean;
  default_merge_strategy: boolean;
}
