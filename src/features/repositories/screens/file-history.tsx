import { Stack } from 'expo-router';

import { encodeFilePath } from '@/api/client';
import { usePagedQuery } from '@/api/hooks';
import { ErrorState, PagedList, Screen } from '@/ui';
import { repoKey, repoPath } from '../api';
import { CommitRow } from '../components/commit-row';
import { basename } from '../files';
import { useRepoRoute, useResolvedRef } from '../hooks';
import type { FileHistoryEntry } from '../types';

export function FileHistoryScreen() {
  const { id, params } = useRepoRoute<'ref' | 'path'>();
  const filePath = params.path ?? '';
  const resolved = useResolvedRef(id, params.ref);
  const hash = resolved.data?.hash;
  const history = usePagedQuery<FileHistoryEntry>(
    [...repoKey(id), 'file-history', hash, filePath],
    `${repoPath(id)}/filehistory/${hash}/${encodeFilePath(filePath)}`,
    // Commits come back as stubs unless these are asked for.
    { fields: '+values.commit.date,+values.commit.message,+values.commit.author.raw,+values.commit.author.user' },
    { enabled: !!hash },
  );
  return (
    <>
      <Stack.Screen options={{ title: `History of ${basename(filePath)}` }} />
      {resolved.error ? (
        <Screen>
          <ErrorState error={resolved.error} onRetry={() => void resolved.refetch()} />
        </Screen>
      ) : (
        <PagedList
          result={history}
          keyExtractor={(e) => `${e.commit.hash}:${e.path}`}
          empty={{ title: 'No history', message: 'No commits changed this file.', icon: 'history' }}
          renderItem={(e) => <CommitRow repo={id} commit={e.commit} detail={e.path === filePath ? undefined : `as ${e.path}`} />}
        />
      )}
    </>
  );
}
