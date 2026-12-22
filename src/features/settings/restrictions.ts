/** What each kind of branch restriction does, in plain words, and what it needs. */
export interface RestrictionKind {
  kind: string;
  title: string;
  /** What happens to matching branches. */
  effect: string;
  input?: 'people' | 'count';
  countLabel?: string;
  /** A check on pull requests, which only blocks merging together with enforce_merge_checks. */
  mergeCheck?: boolean;
  premium?: boolean;
}

export const RESTRICTION_KINDS: RestrictionKind[] = [
  { kind: 'push', title: 'Limit who can push', effect: 'Only the people and groups chosen here can push. With nobody chosen, no one can push.', input: 'people' },
  { kind: 'restrict_merges', title: 'Limit who can merge', effect: 'Only the people and groups chosen here can merge pull requests. With nobody chosen, no one can merge.', input: 'people' },
  { kind: 'delete', title: 'Block deleting', effect: 'No one can delete these branches.' },
  { kind: 'force', title: 'Block force pushes', effect: 'No one can rewrite the history of these branches.' },
  { kind: 'require_approvals_to_merge', title: 'Require approvals', effect: 'Pull requests need a number of approvals before merging.', input: 'count', countLabel: 'Approvals needed', mergeCheck: true },
  { kind: 'require_default_reviewer_approvals_to_merge', title: 'Require default reviewer approvals', effect: 'Pull requests need approvals from default reviewers.', input: 'count', countLabel: 'Default reviewer approvals needed', mergeCheck: true },
  { kind: 'require_review_group_approvals_to_merge', title: 'Require review group approvals', effect: 'Pull requests need approval from the review groups.', mergeCheck: true },
  { kind: 'require_no_changes_requested', title: 'Require no requested changes', effect: 'Pull requests can’t merge while a reviewer is asking for changes.', mergeCheck: true },
  { kind: 'require_passing_builds_to_merge', title: 'Require passing builds', effect: 'Pull requests need successful builds on their last commit.', input: 'count', countLabel: 'Successful builds needed', mergeCheck: true },
  { kind: 'require_tasks_to_be_completed', title: 'Require completed tasks', effect: 'Every task on a pull request must be resolved.', mergeCheck: true },
  { kind: 'require_all_comments_resolved', title: 'Require resolved comments', effect: 'Every comment on a pull request must be resolved.', mergeCheck: true },
  { kind: 'require_commits_behind', title: 'Limit how far behind', effect: 'The source branch can’t be too far behind the destination.', input: 'count', countLabel: 'Most commits behind', mergeCheck: true },
  { kind: 'require_all_dependencies_merged', title: 'Require merged dependencies', effect: 'Pull requests this one depends on must merge first.', mergeCheck: true },
  { kind: 'enforce_merge_checks', title: 'Block merging until checks pass', effect: 'Without this, unmet merge checks only warn.', premium: true },
  { kind: 'allow_auto_merge_when_builds_pass', title: 'Allow auto-merge', effect: 'Pull requests can be set to merge by themselves once builds pass.' },
  { kind: 'reset_pullrequest_approvals_on_change', title: 'Reset approvals on new commits', effect: 'Approvals are removed when the source branch changes.', premium: true },
  { kind: 'smart_reset_pullrequest_approvals', title: 'Reset approvals when changes differ', effect: 'Approvals are removed only when the diff actually changes.', premium: true },
  { kind: 'reset_pullrequest_changes_requested_on_change', title: 'Reset requested changes on new commits', effect: 'Requests for changes are cleared when the source branch changes.' },
];

export const restrictionKind = (kind: string): RestrictionKind => RESTRICTION_KINDS.find((k) => k.kind === kind) ?? { kind, title: kind, effect: '' };

export const BRANCH_TYPES = ['development', 'production', 'feature', 'bugfix', 'release', 'hotfix'] as const;

export interface Restriction {
  id: number;
  kind: string;
  branch_match_kind: 'glob' | 'branching_model';
  pattern?: string;
  branch_type?: string;
  value?: number | null;
  users?: { uuid: string; display_name: string }[];
  groups?: { slug: string; name?: string }[];
}

export const branchLabel = (r: Pick<Restriction, 'branch_match_kind' | 'branch_type' | 'pattern'>) =>
  r.branch_match_kind === 'branching_model' ? `${r.branch_type![0].toUpperCase()}${r.branch_type!.slice(1)} branches` : (r.pattern ?? '');

/** One line for lists: the rule with its number or exceptions filled in. */
export function restrictionSummary(r: Restriction): string {
  const info = restrictionKind(r.kind);
  if (info.input === 'count') return `${info.countLabel}: ${r.value}`;
  if (info.input === 'people') {
    const names = [...(r.users ?? []).map((u) => u.display_name), ...(r.groups ?? []).map((g) => g.name ?? g.slug)];
    return names.length ? `Allowed: ${names.join(', ')}` : 'No one is allowed';
  }
  return info.effect;
}
