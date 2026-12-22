import { clientWith, mockClient } from '@/test-utils';
import { fetchRecentPipelines } from '../recent';

const repositories = ['northwind/payments-api', 'northwind/storefront-web', 'northwind/infrastructure'].map((full_name) => ({ full_name }));

test('runs from several repositories are merged, newest first', async () => {
  const { runs, failed } = await fetchRecentPipelines(mockClient().client, repositories, 5);
  expect(failed).toBe(0);
  expect(runs).toHaveLength(5);
  expect(new Set(runs.map((r) => r.repo.repo))).toEqual(new Set(['payments-api', 'storefront-web']));
  const dates = runs.map((r) => r.pipeline.created_on);
  expect(dates).toEqual([...dates].sort().reverse());
});

test('one repository that fails does not hide the others, but all of them failing is an error', async () => {
  const respond = (status: number, body: unknown) => ({ status, headers: { get: () => null }, text: async () => JSON.stringify(body) });
  const some = clientWith(async (url) => (url.includes('/payments-api/') ? respond(403, {}) : respond(200, { values: [] })));
  await expect(fetchRecentPipelines(some, repositories, 5)).resolves.toEqual({ runs: [], failed: 1 });
  const none = clientWith(async () => respond(500, {}));
  await expect(fetchRecentPipelines(none, repositories, 5)).rejects.toMatchObject({ kind: 'server' });
});
