/**
 * Saving a repository file or download and handing it to the share sheet. Source is sensitive,
 * so the copy lives in the cache only while the sheet is open.
 */
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import type { BitbucketClient } from '@/api/client';
import { basename } from './files';

async function share(filename: string, fill: (file: File) => Promise<unknown>) {
  const directory = new Directory(Paths.cache, 'exports');
  directory.create({ idempotent: true, intermediates: true });
  const file = new File(directory, basename(filename).replace(/^\.+/, '') || 'file');
  try {
    await fill(file);
    await Sharing.shareAsync(file.uri);
  } finally {
    if (file.exists) file.delete();
  }
}

/** A file from the source tree, which the API serves directly. The demo has only text. */
export function shareSourceFile(client: BitbucketClient, apiPath: string, filename: string, demo: boolean) {
  return share(filename, async (file) => {
    if (demo) return file.write(await client.getText(apiPath));
    const source = await client.mediaSource(apiPath);
    await File.downloadFileAsync(source.uri, file, { headers: source.headers, idempotent: true });
  });
}

/**
 * A repository download. Bitbucket redirects to a signed storage URL that rejects requests
 * carrying our credentials, so the redirect is followed by hand, without them.
 */
export function shareDownload(client: BitbucketClient, apiPath: string, filename: string) {
  return share(filename, async (file) => {
    const response = await client.send('GET', apiPath, undefined, { redirect: 'manual' });
    const signed = response.headers.get('Location');
    if (signed) await File.downloadFileAsync(signed, file, { idempotent: true });
    else file.write(await response.text());
  });
}
