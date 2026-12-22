import { mockSshKey, settingsState } from '@/mocks/settings';
import { mockClient } from '@/test-utils';

const REPO = '/repositories/northwind/storefront-web';

test('writing a repository branching model stops it inheriting', async () => {
  const { client } = mockClient();
  expect(await client.get(`${REPO}/override-settings`)).toMatchObject({ branching_model: true });
  await client.put(`${REPO}/branching-model/settings`, { production: { enabled: true, use_mainbranch: true } });
  expect(await client.get(`${REPO}/override-settings`)).toMatchObject({ branching_model: false });
});

test('webhooks keep their secret unless told otherwise, and never return it', async () => {
  const { client } = mockClient();
  const made = await client.post<{ uuid: string }>(`${REPO}/hooks`, { url: 'https://a.example', events: ['repo:push'], secret: 's3cret' });
  expect(JSON.stringify(made)).not.toContain('s3cret');
  const url = `${REPO}/hooks/${encodeURIComponent(made.uuid)}`;
  expect(await client.put(url, { url: 'https://a.example', events: ['repo:push'] })).toMatchObject({ secret_set: true, active: false });
  expect(await client.put(url, { url: 'https://a.example', events: ['repo:push'], secret: null })).toMatchObject({ secret_set: false });
  await client.delete(url);
  await expect(client.get(url)).rejects.toMatchObject({ kind: 'not-found' });
});

test('branch restrictions are unique per kind and branch, and validate their value', async () => {
  const { client, db } = mockClient();
  const url = `${REPO}/branch-restrictions`;
  await expect(client.post(url, { kind: 'push', pattern: 'main', users: [], groups: [] })).rejects.toMatchObject({ kind: 'conflict' });
  await expect(client.post(url, { kind: 'require_approvals_to_merge', pattern: 'x' })).rejects.toMatchObject({ status: 400 });
  settingsState(db).premium = false;
  await expect(client.post(url, { kind: 'enforce_merge_checks', pattern: 'x' })).rejects.toThrow('premium');
});

test('keys refuse duplicates and private keys', async () => {
  const { client } = mockClient();
  const body = { key: mockSshKey(9), label: 'ci' };
  await client.post(`${REPO}/deploy-keys`, body);
  await expect(client.post(`${REPO}/deploy-keys`, body)).rejects.toThrow('already added');
  await expect(client.post(`${REPO}/deploy-keys`, { key: '-----BEGIN OPENSSH PRIVATE KEY-----' })).rejects.toThrow('private key');
});

test('effective access combines direct, project and group grants', async () => {
  const { client } = mockClient();
  const page = await client.get<{ values: { permission: string; user: { nickname: string } }[] }>(
    '/workspaces/northwind/permissions/repositories/storefront-web',
  );
  expect(page.values.find((v) => v.user.nickname === 'mei')?.permission).toBe('write'); // read directly, write via a group
});

test('non-admins are refused', async () => {
  const { client, db } = mockClient();
  settingsState(db).notAdmin.add('northwind/storefront-web');
  await expect(client.get(`${REPO}/hooks`)).rejects.toMatchObject({ kind: 'forbidden' });
});
