export const KINDS = ['feature', 'bugfix', 'release', 'hotfix'] as const;

export interface BranchSetting {
  name: string | null;
  use_mainbranch: boolean;
  enabled?: boolean;
  /** False when the named branch has since been deleted. */
  is_valid?: boolean;
}
export interface BranchType {
  kind: (typeof KINDS)[number];
  enabled: boolean;
  prefix: string;
}
export interface BranchingSettings {
  development: BranchSetting;
  production: BranchSetting;
  branch_types: BranchType[];
}

/** The reason Bitbucket would refuse these settings, so it can be shown next to the field. */
export function branchingProblems({ development, production, branch_types }: BranchingSettings): Record<string, string> {
  const problems: Record<string, string> = {};
  if (!development.use_mainbranch && !development.name?.trim()) problems.development = 'Enter a branch name.';
  if (production.enabled && !production.use_mainbranch && !production.name?.trim()) problems.production = 'Enter a branch name.';
  const enabled = branch_types.filter((t) => t.enabled);
  for (const type of enabled) {
    const clash = enabled.find((t) => t !== type && (t.prefix.startsWith(type.prefix) || type.prefix.startsWith(t.prefix)));
    if (!type.prefix) problems[type.kind] = 'Enter a prefix.';
    else if (/[*\s~^:?[\\]/.test(type.prefix)) problems[type.kind] = "A prefix can't contain spaces or * ~ ^ : ? [ \\";
    else if (clash) problems[type.kind] = `Overlaps the ${clash.kind} prefix.`;
  }
  return problems;
}

export function branchingPayload({ development, production, branch_types }: BranchingSettings) {
  // Bitbucket refuses a name alongside use_mainbranch, including one it stored earlier.
  const name = (b: BranchSetting) => (b.use_mainbranch ? null : (b.name?.trim() ?? null));
  return {
    development: { use_mainbranch: development.use_mainbranch, name: name(development) },
    production: production.enabled ? { enabled: true, use_mainbranch: production.use_mainbranch, name: name(production) } : { enabled: false },
    branch_types: branch_types.map(({ kind, enabled, prefix }) => (enabled ? { kind, enabled, prefix } : { kind, enabled })),
  };
}
