import spec from '../../../../spec/bitbucket.swagger.json';
import { scopeGaps, scopeGroups, worthWarning } from '../scopes';

const all = scopeGroups.flatMap((g) => g.scopes);

test("covers every scope Bitbucket's API asks for", () => {
  const asked = new Set<string>();
  for (const operations of Object.values(spec.paths)) {
    for (const operation of Object.values(operations) as { deprecated?: boolean; 'x-atlassian-oauth2-scopes'?: { scopes: string[] }[] }[]) {
      if (!operation.deprecated) operation['x-atlassian-oauth2-scopes']?.forEach((entry) => entry.scopes.forEach((s) => asked.add(s.replace(':bitbucket', ''))));
    }
  }
  expect([...all].sort()).toEqual([...asked].sort());
});

test('a full token has no gaps, and unknown scopes raise no alarm', () => {
  expect(scopeGaps(all)).toEqual([]);
  expect(scopeGaps(undefined)).toEqual([]);
  expect(scopeGaps([])).toEqual([]);
});

test('write access does not stand in for read access', () => {
  const gaps = scopeGaps(all.filter((s) => s !== 'read:pullrequest'));
  expect(gaps.map((g) => [g.feature, g.missing])).toEqual([['Pull requests', ['read:pullrequest']]]);
});

test('missing administration scopes are not worth a warning', () => {
  const gaps = scopeGaps(all.filter((s) => !s.startsWith('admin:') && s !== 'write:snippet'));
  expect(gaps.length).toBeGreaterThan(1);
  expect(worthWarning(gaps).map((g) => g.feature)).toEqual(['Snippets']);
});
