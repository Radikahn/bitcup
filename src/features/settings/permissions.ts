import type { Permission } from './types';

export const LEVELS: Record<Exclude<Permission, 'none'>, { label: string; allows: string }> = {
  read: { label: 'Read', allows: 'View and clone the code, and comment.' },
  write: { label: 'Write', allows: 'Read, push, and merge pull requests.' },
  'create-repo': { label: 'Create', allows: 'Write, and create repositories in the project.' },
  admin: { label: 'Admin', allows: 'Everything, including changing access, settings and deleting.' },
};

const RANK: Permission[] = ['none', 'read', 'write', 'create-repo', 'admin'];
export const isLower = (next: Permission, current: Permission) => RANK.indexOf(next) < RANK.indexOf(current);
export const levelLabel = (permission: Permission) => (permission === 'none' ? 'No access' : LEVELS[permission].label);

export const SELF_WARNING =
  "This is your own access. Unless a group, the project or the workspace also gives it to you, you'll lose it and may not be able to undo this.";
