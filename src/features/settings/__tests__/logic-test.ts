import { branchingPayload, branchingProblems, type BranchingSettings } from '../branching';
import { restrictionSummary, RESTRICTION_KINDS } from '../restrictions';
import { draftFrom, webhookPayload } from '../webhooks';
import spec from '../../../../spec/bitbucket.swagger.json';

test('every restriction kind in the API is described', () => {
  const kinds = (spec as any).definitions.branchrestriction.allOf[1].properties.kind.enum;
  expect(RESTRICTION_KINDS.map((k) => k.kind).sort()).toEqual([...kinds].sort());
});

test('an empty allow list says so', () => {
  expect(restrictionSummary({ id: 1, kind: 'push', branch_match_kind: 'glob', users: [], groups: [] })).toBe('No one is allowed');
});

const settings: BranchingSettings = {
  development: { use_mainbranch: true, name: 'old' },
  production: { use_mainbranch: false, name: '', enabled: false },
  branch_types: [
    { kind: 'feature', enabled: true, prefix: 'a/' },
    { kind: 'bugfix', enabled: true, prefix: 'a/b/' },
    { kind: 'release', enabled: false, prefix: '*' },
    { kind: 'hotfix', enabled: true, prefix: 'hot fix/' },
  ],
};

test('branching problems match what Bitbucket refuses', () => {
  expect(Object.keys(branchingProblems(settings)).sort()).toEqual(['bugfix', 'feature', 'hotfix']);
});

test('the branch name is dropped when following the main branch', () => {
  const body = branchingPayload(settings);
  expect(body.development).toEqual({ use_mainbranch: true, name: null });
  expect(body.production).toEqual({ enabled: false });
  expect(body.branch_types[2]).toEqual({ kind: 'release', enabled: false });
});

test('a webhook secret is only sent when it changes', () => {
  const draft = draftFrom({ uuid: '{1}', url: 'https://a.example', events: ['repo:push'], active: false, secret_set: true });
  expect(webhookPayload(draft)).not.toHaveProperty('secret');
  expect(webhookPayload(draft).active).toBe(false);
  expect(webhookPayload({ ...draft, secret: 'new' })).toHaveProperty('secret', 'new');
  expect(webhookPayload({ ...draft, removeSecret: true })).toHaveProperty('secret', null);
});
