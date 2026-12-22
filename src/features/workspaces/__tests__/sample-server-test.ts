import { path, type Page } from '@/api/client';
import type { Comment, Project } from '@/api/models';
import { mockClient } from '@/test-utils';
import { NO_FILTERS, repositorySlug, searchCode } from '../search/code-search';
import { isWatching, saveSnippet, type Snippet, type SnippetRevision } from '../snippets/api';

describe('projects', () => {
  const projects = '/workspaces/northwind/projects';

  test('create, rename the key, and delete an empty project', async () => {
    const { client } = mockClient();
    await client.post<Project>(projects, { name: 'Ops', key: 'OPS' });
    const renamed = await client.put<Project>(`${projects}/OPS`, { key: 'OPS2' });
    expect(renamed).toMatchObject({ name: 'Ops', key: 'OPS2' });
    await expect(client.get(`${projects}/OPS`)).rejects.toMatchObject({ kind: 'not-found' });
    await client.delete(`${projects}/OPS2`);
    await expect(client.get(`${projects}/OPS2`)).rejects.toMatchObject({ kind: 'not-found' });
  });

  test('reports taken and malformed keys per field, and keeps projects with repositories', async () => {
    const { client } = mockClient();
    await expect(client.post(projects, { name: 'Again', key: 'STORE' })).rejects.toMatchObject({ fields: { __all__: [expect.any(String)] } });
    await expect(client.post(projects, { name: 'Bad', key: '1 x' })).rejects.toMatchObject({ fields: { key: [expect.any(String)] } });
    await expect(client.delete(`${projects}/STORE`)).rejects.toMatchObject({ kind: 'forbidden', message: 'Non-empty project deletion forbidden' });
  });
});

describe('code search', () => {
  const search = (term: string, filters = {}) => {
    const { client } = mockClient();
    return searchCode(client, 'northwind', term, { ...NO_FILTERS, ...filters });
  };
  const paths = async (term: string, filters = {}) => (await search(term, filters)).matched_files.map((f) => f.path);

  test('finds lines in default branches and marks them', async () => {
    const response = await search('cartReducer', { path: 'src/cart' });
    const [file] = response.matched_files;
    expect(file.path).toBe('src/cart/cart.ts');
    expect(repositorySlug(file, response.repositories)).toBe('storefront-web');
    const [[line, start, end]] = file.matched_chunks[0].matched_ranges;
    const text = file.matched_chunks[0].source_code.split('\n')[line - file.matched_chunks[0].line_range.start];
    expect(text.slice(start, end)).toBe('cartReducer');
    // Only on a branch, so not indexed.
    expect(await paths('applyDiscounts')).toEqual([]);
  });

  test('filters by repository, path and language together', async () => {
    expect(await paths('production', { language: 'terraform' })).toEqual(['production/main.tf']);
    expect(await paths('amount', { repository: 'payments-*' })).not.toContain('src/lib/money.ts');
    expect(await paths('amount', { repository: 'storefront-web', path: '*/money.ts' })).toEqual(['src/lib/money.ts']);
    expect(await paths('amount', { repository: 'storefront-web', path: 'money.ts', language: 'go' })).toEqual([]);
  });

  test('pages with a cursor that is tied to the search', async () => {
    const { client } = mockClient();
    const body = { query: { search_term: 'e' }, config: { max_results: 2 } };
    const url = '/workspaces/northwind/codesearch';
    const first = await client.post<any>(url, body);
    expect(first.pagination.has_more).toBe(true);
    const next = { ...body, request_id: first.id, pagination: { next_cursor: first.pagination.next_cursor } };
    const second = await client.post<any>(url, next);
    expect(second.matched_files[0].path).not.toBe(first.matched_files[0].path);
    await expect(client.post(url, { ...next, query: { search_term: 'other' } })).rejects.toMatchObject({ status: 400 });
  });
});

describe('snippets', () => {
  const filesOf = async (client: ReturnType<typeof mockClient>['client'], snippet: Snippet) =>
    Object.fromEntries(
      await Promise.all(Object.entries(snippet.files!).map(async ([name, f]) => [name, await client.getText(f.links.self.href)] as const)),
    );

  test('create with several files, then change, add and remove them', async () => {
    const { client } = mockClient();
    const made = await saveSnippet(client, 'northwind', {
      title: 'Notes',
      isPrivate: true,
      files: [
        { name: 'my notes é.md', content: '# Hi\r\n\nbitcup-snippet-boundary\n' },
        { name: 'b.py', content: 'x = 1' },
      ],
    });
    expect(made.is_private).toBe(true);
    expect(await filesOf(client, made)).toEqual({ 'my notes é.md': '# Hi\r\n\nbitcup-snippet-boundary\n', 'b.py': 'x = 1' });

    const changed = await saveSnippet(
      client,
      'northwind',
      { title: 'Renamed', isPrivate: false, files: [{ name: 'c.py', content: 'y = 2\n' }], removed: ['my notes é.md'] },
      made.id,
    );
    expect(changed).toMatchObject({ title: 'Renamed', is_private: false });
    expect(await filesOf(client, changed)).toEqual({ 'b.py': 'x = 1', 'c.py': 'y = 2\n' });

    const history = await client.get<Page<SnippetRevision>>(path`/snippets/northwind/${made.id}/commits`);
    expect(history.values).toHaveLength(2);
    const old = await client.get<Snippet>(path`/snippets/northwind/${made.id}/${history.values[1].hash}`);
    expect(Object.keys(old.files!)).toEqual(['my notes é.md', 'b.py']);
  });

  test('lists leave out the creator unless asked', async () => {
    const { client } = mockClient();
    const plain = await client.get<Page<Snippet>>('/snippets/northwind');
    expect(plain.values[0].creator).toBeUndefined();
    const full = await client.get<Page<Snippet>>('/snippets/northwind', { query: { fields: '+values.creator' } });
    expect(full.values[0].creator?.display_name).toBeTruthy();
  });

  test('comments and watching', async () => {
    const { client } = mockClient();
    const url = '/snippets/northwind/Zr4mLe';
    expect(await isWatching(client, 'northwind', 'Zr4mLe')).toBe(false);
    await client.put(`${url}/watch`);
    expect(await isWatching(client, 'northwind', 'Zr4mLe')).toBe(true);

    const made = await client.post<Comment>(`${url}/comments`, { content: { raw: 'Nice' } });
    await client.put(`${url}/comments/${made.id}`, { content: { raw: 'Very nice' } });
    expect((await client.get<Page<Comment>>(`${url}/comments`)).values.map((c) => c.content.raw)).toEqual(['Very nice']);
    await client.delete(`${url}/comments/${made.id}`);
    expect((await client.get<Page<Comment>>(`${url}/comments`)).values).toEqual([]);
  });
});
