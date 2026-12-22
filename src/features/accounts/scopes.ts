import type { Session } from '@/auth/session';

interface ScopeGroup {
  feature: string;
  /** Without the ":bitbucket" suffix they all share. */
  scopes: string[];
  /** Completes "Without these, …". */
  without: string;
  /** `basic` and `everyday` are worth a warning; `admin` is opt-in. */
  level: 'basic' | 'everyday' | 'admin';
}

/**
 * What each API token scope is for. Write scopes don't include read ones, so both are listed.
 * scopes-test checks that this covers every scope Bitbucket's spec asks for.
 */
export const scopeGroups: ScopeGroup[] = [
  { feature: 'Sign in', scopes: ['read:user'], without: "you can't sign in", level: 'basic' },
  { feature: 'Workspaces and projects', scopes: ['read:workspace', 'read:project'], without: "workspaces, projects and members won't load", level: 'basic' },
  { feature: 'Repositories and code', scopes: ['read:repository'], without: "repositories, code and commits won't load", level: 'basic' },
  { feature: 'Pull requests', scopes: ['read:pullrequest'], without: "pull requests won't load", level: 'basic' },
  { feature: 'Pipelines', scopes: ['read:pipeline'], without: "pipelines and deployments won't load", level: 'basic' },
  { feature: 'Review and merge', scopes: ['write:pullrequest'], without: "you can't create, comment on, approve or merge pull requests", level: 'everyday' },
  { feature: 'Edit code', scopes: ['write:repository'], without: "you can't edit files, comment on commits or manage branches", level: 'everyday' },
  { feature: 'Run pipelines', scopes: ['write:pipeline'], without: "you can't run or stop pipelines", level: 'everyday' },
  { feature: 'Snippets', scopes: ['read:snippet', 'write:snippet', 'delete:snippet'], without: 'snippets are limited or unavailable', level: 'everyday' },
  { feature: 'Manage repositories', scopes: ['admin:repository', 'delete:repository'], without: "you can't create, configure or delete repositories", level: 'admin' },
  { feature: 'Manage projects', scopes: ['admin:project'], without: "you can't create or configure projects", level: 'admin' },
  { feature: 'Manage access', scopes: ['write:permission', 'delete:permission'], without: "you can't change who has access", level: 'admin' },
  { feature: 'Configure pipelines', scopes: ['admin:pipeline'], without: "you can't change pipeline variables, schedules or settings", level: 'admin' },
  { feature: 'Runners', scopes: ['read:runner', 'write:runner'], without: 'runners are limited or unavailable', level: 'admin' },
  { feature: 'Webhooks', scopes: ['read:webhook', 'write:webhook', 'delete:webhook'], without: 'webhooks are limited or unavailable', level: 'admin' },
  { feature: 'SSH and deploy keys', scopes: ['read:ssh-key', 'write:ssh-key', 'delete:ssh-key'], without: 'SSH and deploy keys are limited or unavailable', level: 'admin' },
  { feature: 'GPG keys', scopes: ['read:gpg-key', 'write:gpg-key', 'delete:gpg-key'], without: 'GPG keys are limited or unavailable', level: 'admin' },
];

export interface ScopeGap extends ScopeGroup {
  missing: string[];
}

/** Features a token can't fully use. Empty when Bitbucket didn't say what the token may do. */
export function scopeGaps(granted: string[] | undefined): ScopeGap[] {
  if (!granted?.length) return [];
  const held = new Set(granted);
  return scopeGroups.flatMap((group) => {
    const missing = group.scopes.filter((scope) => !held.has(scope));
    return missing.length ? [{ ...group, missing }] : [];
  });
}

export const gapsFor = (session: Session) => (session.kind === 'api-token' ? scopeGaps(session.scopes) : []);
export const worthWarning = (gaps: ScopeGap[]) => gaps.filter((gap) => gap.level !== 'admin');
