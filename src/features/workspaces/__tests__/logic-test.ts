import { clientWith } from '@/test-utils';
import { fetchRecentPipelines, fetchReviewRequests, REVIEW_REPOS } from '../home-data';
import { suggestKey } from '../projects';
import { buildFilters, NO_FILTERS } from '../search/code-search';
import { chunkLines } from '../search/code-results';
import { segments } from '../search/highlight';
import { addRecent } from '../search/recent-searches';
import { fileNameError } from '../snippets/api';
import { changes } from '../snippets/form';

const repos = Array.from({ length: 8 }, (_, i) => ({ full_name: `ws/r${i}`, name: `r${i}`, uuid: `{${i}}` }) as never);
const respond = (status: number, body: unknown) => ({ status, headers: { get: () => null }, text: async () => JSON.stringify(body) });

describe('home data', () => {
  const pr = (id: number, extra = {}) => ({ id, updated_on: `2026-01-0${id}`, participants: [], ...extra });

  test('asks only a few repositories, and keeps pull requests still waiting for a verdict', async () => {
    const urls: string[] = [];
    const client = clientWith(async (url) => {
      urls.push(url);
      if (!url.includes('/r0/')) return respond(200, { values: [] });
      return respond(200, {
        values: [pr(1), pr(2, { draft: true }), pr(3, { participants: [{ user: { uuid: 'me' }, state: 'approved' }] }), pr(4)],
      });
    });
    const result = await fetchReviewRequests(client, repos, 'me');
    expect(urls).toHaveLength(REVIEW_REPOS);
    expect(result.items.map((p) => p.id)).toEqual([4, 1]);
  });

  test('one broken repository does not hide the others, but all of them failing is an error', async () => {
    const some = clientWith(async (url) => (url.includes('/r1/') ? respond(403, {}) : respond(200, { values: [] })));
    await expect(fetchRecentPipelines(some, repos)).resolves.toEqual({ items: [], failed: 1 });
    const none = clientWith(async () => respond(500, {}));
    await expect(fetchRecentPipelines(none, repos)).rejects.toMatchObject({ kind: 'server' });
  });
});

test('search filters use wildcards only when the value has one', () => {
  expect(buildFilters(NO_FILTERS)).toBeUndefined();
  expect(buildFilters({ ...NO_FILTERS, path: ' src/lib ' })).toEqual({ attribute: 'path', eq: 'src/lib' });
  expect(buildFilters({ repository: 'web-*', path: '', language: 'go' })).toEqual({
    and: [
      { attribute: 'repository', wildcard: 'web-*' },
      { attribute: 'language', eq: 'go' },
    ],
  });
});

test('chunks are numbered, and matches Bitbucket left unmarked are still found', () => {
  const lines = chunkLines(
    { source_code: 'function total() {\n  return subtotal;\n}', line_range: { start: 7, end: 9 }, matched_line_numbers: [], matched_ranges: [[7, 9, 14]] },
    'total',
  );
  expect(lines.map((l) => [l.number, l.ranges])).toEqual([
    [7, [[9, 14]]],
    [8, [[12, 17]]],
    [9, []],
  ]);
});

test('overlapping highlight ranges never repeat text', () => {
  expect(segments('abcdef', [[2, 4], [0, 3]]).map((s) => `${s.text}:${s.match}`)).toEqual(['abc:true', 'd:true', 'ef:false']);
});

test('recent searches move repeats to the front and stay short', () => {
  expect(addRecent(['a', 'B'], ' b ')).toEqual(['b', 'a']);
  expect(addRecent(['a'], '  ')).toEqual(['a']);
  expect(addRecent(Array.from({ length: 8 }, (_, i) => `${i}`), 'new')).toHaveLength(8);
});

test('project keys are suggested from the name', () => {
  expect(suggestKey('Data platform tools')).toBe('DPT');
  expect(suggestKey('Storefront')).toBe('STOR');
  expect(suggestKey('2 fast')).toBe('F');
});

test('snippet edits send only what changed, and delete old names', () => {
  const originals = [
    { name: 'a.txt', content: 'a' },
    { name: 'b.txt', content: 'b' },
    { name: 'logo.png', content: null },
    { name: 'gone.txt', content: 'g' },
  ];
  const [a, b, logo] = originals;
  const fields = [
    { ...a, original: a },
    { name: 'renamed.txt', content: 'b', original: b },
    { ...logo, original: logo },
    { name: 'new.txt', content: 'n' },
  ];
  expect(changes(fields, originals)).toEqual({
    files: [
      { name: 'renamed.txt', content: 'b' },
      { name: 'new.txt', content: 'n' },
    ],
    removed: ['b.txt', 'gone.txt'],
  });
  expect(fileNameError('a/b', ['a/b'])).toBeTruthy();
  expect(fileNameError('a', ['a', 'a '])).toBeTruthy();
  expect(fileNameError('a', ['a', 'b'])).toBeUndefined();
});
