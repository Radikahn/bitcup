import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { clearExports, shareFile } from '../share-file';

const folder = new Directory(Paths.cache, 'exports');
const left = (at = folder): string[] => (at.exists ? at.list().flatMap((f) => (f instanceof Directory ? left(f) : [f.name])) : []);
jest.mock('expo-sharing', () => ({ shareAsync: jest.fn() }));
const sheet = jest.mocked(Sharing.shareAsync);

test('the copy exists only while the sheet is open, whatever happens', async () => {
  sheet.mockImplementation(async (uri) => expect(new File(uri).textSync()).toBe('secret'));
  await shareFile('../../.env', (file) => file.write('secret'));
  expect(sheet).toHaveBeenLastCalledWith(expect.stringMatching(/\/exports\/\d+\/env$/), undefined);
  expect(left()).toEqual([]);

  sheet.mockRejectedValue(new Error('No sheet'));
  await expect(shareFile('a.ts', (file) => file.write('secret'))).rejects.toThrow('No sheet');
  await expect(shareFile('a.ts', (file) => (file.write('half'), Promise.reject(new Error('Offline'))))).rejects.toThrow('Offline');
  expect(left()).toEqual([]);
});

test('two shares of one name keep their own copies', async () => {
  let close!: () => void;
  sheet.mockImplementationOnce(() => new Promise<void>((resolve) => (close = resolve)));
  const first = shareFile('a.ts', (file) => file.write('one'));
  await Promise.resolve();
  sheet.mockResolvedValueOnce();
  await shareFile('a.ts', (file) => file.write('two'));
  expect(left()).toEqual(['a.ts']);
  close();
  await first;
  expect(left()).toEqual([]);
});

test('copies left by a closed app go at the next start', () => {
  const old = new Directory(folder, 'old');
  old.create({ intermediates: true });
  new File(old, 'a.ts').write('secret');
  clearExports();
  expect(left()).toEqual([]);
});
