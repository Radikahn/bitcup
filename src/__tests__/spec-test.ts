import { readFileSync } from 'fs';

import { createMockBitbucket } from '@/mocks';

const spec = JSON.parse(readFileSync('spec/bitbucket.swagger.json', 'utf8')) as {
  paths: Record<string, Record<string, { deprecated?: boolean }>>;
};
const normalize = (template: string) => template.replace(/\{[^}]+\}/g, '{}').replace(/\/$/, '');
const real = new Map<string, { deprecated?: boolean }>(
  Object.entries(spec.paths).flatMap(([template, operations]) =>
    Object.entries(operations).map(([method, op]) => [`${method.toUpperCase()} ${normalize(template)}`, op]),
  ),
);

/** Real endpoints missing from the published spec. Link to evidence when adding one. */
const UNDOCUMENTED = new Set<string>([]);

test('every sample-server route exists in the real API and is not deprecated', () => {
  const problems = createMockBitbucket()
    .server.routes.map((r) => `${r.method} ${normalize(r.template)}`)
    .filter((key) => !UNDOCUMENTED.has(key) && (!real.has(key) || real.get(key)!.deprecated));
  expect(problems).toEqual([]);
});
