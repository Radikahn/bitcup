import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { usePagedQuery } from '@/api/hooks';
import { useClient } from '@/auth/session-provider';
import { fileSize, plural, timeAgo } from '@/lib/format';
import { Button, confirm, hapticSuccess, IconButton, Loading, PagedList, Row, showError, space } from '@/ui';
import { repoKey, repoPath } from '../api';
import { shareDownload } from '../export-file';
import { useInvalidateRepository, useRepoRoute } from '../hooks';
import type { Download } from '../types';
import { multipartFile, storedName } from '../upload';

/** Files are read into memory to be sent, so very large ones are better uploaded from a computer. */
const MAX_UPLOAD_BYTES = 100_000_000;

export function DownloadsScreen() {
  const { id } = useRepoRoute();
  const client = useClient();
  const invalidate = useInvalidateRepository(id);
  const base = `${repoPath(id)}/downloads`;
  const downloads = usePagedQuery<Download>([...repoKey(id), 'downloads'], base, { pagelen: 30 });
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (label: string, failure: string, work: () => Promise<unknown>) => {
    setBusy(label);
    try {
      await work();
    } catch (error) {
      showError(failure, error);
    } finally {
      setBusy(null);
    }
  };

  const upload = () =>
    run('Uploading', "Couldn't upload", async () => {
      const picked = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
      if (picked.canceled) return;
      const asset = picked.assets[0];
      const file = new File(asset.uri);
      try {
        if (file.size > MAX_UPLOAD_BYTES) throw new Error(`Files over ${fileSize(MAX_UPLOAD_BYTES)} can't be uploaded from BitCup.`);
        const filename = asset.name.normalize('NFC');
        // Bitbucket silently replaces a file of the same name. The list on screen can be old, and
        // holds only the first pages.
        const stored = storedName(filename);
        const existing = await client.getAll<Pick<Download, 'name'>>(base, { query: { pagelen: 100, fields: 'values.name,next' } }, Infinity);
        if (existing.some((d) => d.name === stored)) {
          const ok = await confirm({
            title: `Replace ${stored}?`,
            message: 'A download with this name already exists.',
            action: 'Replace',
            destructive: true,
          });
          if (!ok) return;
        }
        const { body, contentType } = multipartFile('files', filename, await file.bytes());
        await client.send('POST', base, body, undefined, { 'Content-Type': contentType });
        hapticSuccess();
        await invalidate();
      } finally {
        if (file.exists) file.delete();
      }
    });

  const remove = async (name: string) => {
    const ok = await confirm({ title: `Delete ${name}?`, message: "This can't be undone.", action: 'Delete', destructive: true });
    if (!ok) return;
    await run('Deleting', `Couldn't delete ${name}`, async () => {
      await client.delete(`${base}/${encodeURIComponent(name)}`);
      await invalidate();
    });
  };

  return (
    <>
      <Stack.Screen options={{ title: 'Downloads' }} />
      <PagedList
        result={downloads}
        extraData={busy}
        keyExtractor={(d) => d.name}
        empty={{ title: 'No downloads', message: 'Upload build outputs or documents for others to fetch.', icon: 'download' }}
        ListHeaderComponent={
          <View style={styles.header}>
            <Button kind="secondary" title="Upload file" icon="upload" loading={busy === 'Uploading'} disabled={!!busy} onPress={() => void upload()} />
            {busy && busy !== 'Uploading' ? <Loading label={busy} /> : null}
          </View>
        }
        renderItem={(d) => (
          <Row
            title={d.name}
            subtitle={[fileSize(d.size), d.user?.display_name, timeAgo(d.created_on), d.downloads ? plural(d.downloads, 'download') : '']
              .filter(Boolean)
              .join(' · ')}
            leading="file"
            trailing={
              <View style={styles.actions}>
                <IconButton
                  icon="share"
                  label={`Download and share ${d.name}`}
                  onPress={() =>
                    void run('Downloading', `Couldn't download ${d.name}`, () =>
                      shareDownload(client, `${base}/${encodeURIComponent(d.name)}`, d.name),
                    )
                  }
                />
                <IconButton icon="delete" color="danger" label={`Delete ${d.name}`} onPress={() => void remove(d.name)} />
              </View>
            }
          />
        )}
      />
    </>
  );
}

const styles = StyleSheet.create({
  header: { padding: space.lg, gap: space.sm },
  actions: { flexDirection: 'row' },
});
