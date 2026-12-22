/** Reads what can be run out of bitbucket-pipelines.yml. */
import { parse } from 'yaml';

export interface VariableDefinition {
  name: string;
  default?: string;
  allowed?: string[];
  description?: string;
}

export interface Definition {
  type: 'default' | 'branches' | 'tags' | 'custom' | 'pull-requests';
  /** The branch or tag glob, or the custom pipeline's name. Empty for the default. */
  pattern: string;
  variables: VariableDefinition[];
}

const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};

function variablesOf(pipeline: unknown): VariableDefinition[] {
  if (!Array.isArray(pipeline)) return [];
  const declared: unknown = pipeline.map((item) => record(item).variables).find(Array.isArray);
  if (!Array.isArray(declared)) return [];
  return declared.flatMap((entry) => {
    const { name, default: fallback, 'allowed-values': allowed, description } = record(entry);
    if (typeof name !== 'string') return [];
    return {
      name,
      default: fallback === undefined || fallback === null ? undefined : String(fallback),
      allowed: Array.isArray(allowed) ? allowed.map(String) : undefined,
      description: typeof description === 'string' ? description : undefined,
    };
  });
}

/** Throws when the file isn't YAML. */
export function parseDefinitions(source: string): Definition[] {
  // Pipelines files lean on anchors and `<<:` to share steps.
  const pipelines = record(record(parse(source, { merge: true, maxAliasCount: 1000 })).pipelines);
  const found: Definition[] = [];
  if (pipelines.default) found.push({ type: 'default', pattern: '', variables: [] });
  for (const type of ['branches', 'tags', 'custom', 'pull-requests'] as const) {
    for (const [pattern, pipeline] of Object.entries(record(pipelines[type]))) {
      found.push({ type, pattern, variables: type === 'custom' ? variablesOf(pipeline) : [] });
    }
  }
  return found;
}

/** Bitbucket's globs: `*` stays within one path segment, `**` crosses them, `{a,b}` is either. */
export function matchesGlob(pattern: string, name: string): boolean {
  const source = pattern.replace(/\*\*|\*|\{([^}]*)\}|[.+?^$()|[\]\\]/g, (token, options?: string) => {
    if (token === '**') return '.*';
    if (token === '*') return '[^/]*';
    if (options !== undefined) return `(${options.split(',').map((o) => o.trim().replace(/[.*+?^$()|[\]\\]/g, '\\$&')).join('|')})`;
    return `\\${token}`;
  });
  return new RegExp(`^${source}$`).test(name);
}

export type RefKind = 'branch' | 'tag' | 'commit';

export interface Choice {
  key: string;
  title: string;
  subtitle?: string;
  definition?: Definition;
  /** Absent means: let Bitbucket pick the definition from the ref, as a push would. */
  type: 'automatic' | 'custom' | 'pull-requests';
}

/** The pattern `**` is how the file says "any name", which reads as a typo on screen. */
const definedFor = (pattern: string, section: 'branches' | 'tags') => `Defined for ${pattern === '**' ? `all ${section}` : pattern}`;

/** The pipelines that make sense to start on a ref. */
export function choicesFor(definitions: Definition[], kind: RefKind, name: string): Choice[] {
  const choices: Choice[] = [];
  const section = kind === 'tag' ? 'tags' : 'branches';
  const byName = kind === 'commit' ? undefined : definitions.find((d) => d.type === section && matchesGlob(d.pattern, name));
  const fallback = definitions.find((d) => d.type === 'default');
  if (byName) choices.push({ key: 'automatic', type: 'automatic', title: `${kind === 'tag' ? 'Tag' : 'Branch'} pipeline`, subtitle: definedFor(byName.pattern, section) });
  else if (fallback) choices.push({ key: 'automatic', type: 'automatic', title: 'Default pipeline' });

  for (const d of definitions) {
    if (d.type === 'custom') {
      choices.push({ key: `custom:${d.pattern}`, type: 'custom', title: d.pattern, subtitle: 'Custom pipeline', definition: d });
    } else if (d.type === 'pull-requests' && kind === 'branch' && matchesGlob(d.pattern, name)) {
      choices.push({ key: `pr:${d.pattern}`, type: 'pull-requests', title: 'Pull request pipeline', subtitle: definedFor(d.pattern, 'branches'), definition: d });
    }
  }
  return choices;
}
