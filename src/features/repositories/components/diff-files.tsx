import { router } from 'expo-router';

import type { DiffStat } from '@/api/models';
import { plural } from '@/lib/format';
import type { RepoRef } from '@/lib/links';
import { Row, Section, Text } from '@/ui';

/** Past this, loading and laying out the whole diff at once isn't kind to a phone. */
export const isLargeDiff = (files: DiffStat[]) =>
  files.length > 60 || files.reduce((sum, f) => sum + f.lines_added + f.lines_removed, 0) > 3000;

export const diffPath = (file: DiffStat) => (file.new ?? file.old)!.path;

const describe = (file: DiffStat) =>
  file.status === 'renamed' && file.old ? `Renamed from ${file.old.path}` : file.status.charAt(0).toUpperCase() + file.status.slice(1);

/**
 * The files a commit or comparison touches. With `hash` each one opens its own diff, which is
 * also the way into diffs too large to load whole.
 */
export function DiffFiles({ repo, hash, files }: { repo: RepoRef; hash?: string; files: DiffStat[] }) {
  return (
    <Section title={plural(files.length, 'file')}>
      {files.map((file) => (
        <Row
          key={diffPath(file)}
          title={diffPath(file)}
          subtitle={describe(file)}
          titleLines={3}
          trailing={
            <Text variant="caption" color="textMuted" accessibilityLabel={`${file.lines_added} added, ${file.lines_removed} removed`}>
              <Text variant="caption" color="success">
                +{file.lines_added}
              </Text>{' '}
              <Text variant="caption" color="danger">
                −{file.lines_removed}
              </Text>
            </Text>
          }
          onPress={
            hash
              ? () => router.push({ pathname: '/repo/[workspace]/[repo]/commit/[hash]', params: { ...repo, hash, path: diffPath(file) } })
              : undefined
          }
        />
      ))}
    </Section>
  );
}
