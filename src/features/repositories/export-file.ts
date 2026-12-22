/** Saving a repository file or download and handing it to the share sheet. */
import { File } from 'expo-file-system';

import type { BitbucketClient } from '@/api/client';
import { shareFile } from '@/lib/share-file';

/** A file from the source tree, which the API serves directly. The demo has only text. */
export function shareSourceFile(client: BitbucketClient, apiPath: string, filename: string, demo: boolean) {
  return shareFile(filename, async (file) => {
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
  return shareFile(filename, async (file) => {
    const response = await client.send('GET', apiPath, undefined, { redirect: 'manual' });
    const signed = response.headers.get('Location');
    if (signed) await File.downloadFileAsync(signed, file, { idempotent: true });
    else file.write(await response.text());
  });
}
