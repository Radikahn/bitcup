import { Stack } from 'expo-router';

import { firstLine, shortHash, timeAgo } from '@/lib/format';
import { links } from '@/lib/links';
import { Avatar, PagedList, Row } from '@/ui';
import { usePullRequestCommits } from '../queries';
import { usePullRequestRoute } from '../route';

export function PullRequestCommits() {
  const ref = usePullRequestRoute();
  const commits = usePullRequestCommits(ref);
  return (
    <>
      <Stack.Screen options={{ title: 'Commits' }} />
      <PagedList
        result={commits}
        keyExtractor={(c) => c.hash}
        empty={{ title: 'No commits', icon: 'commit' }}
        renderItem={(c) => {
          const name = c.author.user?.display_name ?? c.author.raw.replace(/\s*<.*>$/, '');
          return (
            <Row
              leading={<Avatar account={c.author.user ?? { display_name: name }} />}
              title={firstLine(c.message)}
              subtitle={`${name} · ${timeAgo(c.date)}`}
              trailing={shortHash(c.hash)}
              href={links.commit(ref, c.hash)}
            />
          );
        }}
      />
    </>
  );
}
