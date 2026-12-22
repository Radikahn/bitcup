import type { Commit } from '@/api/models';
import { firstLine, shortHash, timeAgo } from '@/lib/format';
import { links, type RepoRef } from '@/lib/links';
import { Avatar, Row, Text } from '@/ui';

/** The linked account's name, or the name git recorded. */
export const authorName = (commit: Pick<Commit, 'author'>) =>
  commit.author?.user?.display_name ?? commit.author?.raw?.replace(/\s*<[^>]*>\s*$/, '') ?? 'Unknown author';

export function CommitRow({ repo, commit, detail }: { repo: RepoRef; commit: Commit; detail?: string }) {
  const name = authorName(commit);
  return (
    <Row
      title={firstLine(commit.message)}
      subtitle={[name, timeAgo(commit.date), detail].filter(Boolean).join(' · ')}
      leading={<Avatar account={commit.author?.user ?? { display_name: name }} />}
      trailing={
        <Text variant="mono" color="textMuted">
          {shortHash(commit.hash)}
        </Text>
      }
      href={links.commit(repo, commit.hash)}
    />
  );
}
