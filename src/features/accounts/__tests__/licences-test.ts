import { dependencies } from '../../../../package.json';
import licences from '../licences.json';

test('every dependency has its licence listed', () => {
  const listed = new Set(licences.packages.map((p) => p.name));
  const missing = Object.keys(dependencies).filter((name) => !listed.has(name) && !name.startsWith('expo-dev-'));
  // Failing after adding a dependency? Run `bun scripts/licences.ts`.
  expect(missing).toEqual([]);
  for (const { name, text } of licences.packages) expect([name, licences.texts[text].length > 100]).toEqual([name, true]);
});
