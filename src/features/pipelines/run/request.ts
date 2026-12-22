import type { PullRequest } from '@/api/models';
import type { RunRequest } from '../actions';
import type { Target } from '../types';
import type { Choice, RefKind } from './definitions';

export interface RunForm {
  kind: RefKind;
  /** Branch or tag name. */
  name: string;
  /** A commit to run instead of the ref's latest, and the only choice for `commit`. */
  hash?: string;
  choice: Choice;
  /** Needed for a pull request pipeline. */
  pullRequest?: PullRequest;
  variables: { key: string; value: string; secured: boolean }[];
}

export function runRequest({ kind, name, hash, choice, pullRequest, variables }: RunForm): RunRequest {
  const commit = hash ? { type: 'commit', hash } : undefined;
  const selector =
    choice.type === 'automatic'
      ? undefined
      : { type: choice.type === 'custom' ? 'custom' : 'pull-requests', pattern: choice.definition!.pattern };

  let target: Target;
  if (choice.type === 'pull-requests') {
    const { id, source, destination } = pullRequest!;
    target = {
      type: 'pipeline_pullrequest_target',
      source: source.branch.name,
      destination: destination.branch.name,
      destination_commit: destination.commit ?? undefined,
      commit: source.commit ?? undefined,
      pullrequest: { id: String(id) },
      selector,
    };
  } else if (kind === 'commit') {
    target = { type: 'pipeline_commit_target', commit, selector: selector ?? { type: 'default' } };
  } else {
    target = { type: 'pipeline_ref_target', ref_type: kind, ref_name: name, commit, selector };
  }
  return { target, ...(variables.length ? { variables } : {}) };
}
