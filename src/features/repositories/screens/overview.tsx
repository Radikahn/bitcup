import { router, Stack } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { Share, StyleSheet, View } from 'react-native';

import { useApiQuery } from '@/api/hooks';
import { repoCoords, type Commit, type CommitStatus, type Link, type Repository, type TreeEntry } from '@/api/models';
import { fileSize } from '@/lib/format';
import { links, type RepoRef } from '@/lib/links';
import { BuildStatusPill, ErrorState, InlineError, Loading, overallBuildState, Pill, Row, Screen, Section, showError, space, Text } from '@/ui';
import { Markdown } from '@/ui/rich';
import { directoryPath, getBranch, repoKey, repoPath, srcPath } from '../api';
import { CommitRow } from '../components/commit-row';
import { CopyRow } from '../components/copy-row';
import { findReadme, isMarkdown, MAX_INLINE_BYTES, webUrl } from '../files';
import { useCopy, useInvalidateRepository, useRepoRoute, useRepository } from '../hooks';

export function OverviewScreen() {
  const { id } = useRepoRoute();
  const repository = useRepository(id);
  const invalidate = useInvalidateRepository(id);
  return (
    <>
      <Stack.Screen options={{ title: repository.data?.name ?? id.repo }} />
      <Screen onRefresh={invalidate}>
        {repository.data ? (
          <Overview id={id} repo={repository.data} />
        ) : repository.error ? (
          <ErrorState error={repository.error} onRetry={() => void repository.refetch()} />
        ) : (
          <Loading />
        )}
      </Screen>
    </>
  );
}

const cloneUrl = (repo: Repository, name: 'https' | 'ssh') => (repo.links?.clone as Link[] | undefined)?.find((c) => c.name === name)?.href;

function Overview({ id, repo }: { id: RepoRef; repo: Repository }) {
  const main = repo.mainbranch?.name ?? 'main';
  // Null means the branch doesn't exist, which for the main branch means nothing was pushed.
  const head = useApiQuery([...repoKey(id), 'head', main], (client, signal) => getBranch(client, id, main, signal));
  const { copied, copy } = useCopy();
  const empty = head.data === null;
  const https = cloneUrl(repo, 'https');
  const ssh = cloneUrl(repo, 'ssh');
  const web = webUrl.repo(id);

  return (
    <>
      <View style={styles.header}>
        <Text variant="title" accessibilityRole="header">
          {repo.name}
        </Text>
        {repo.description ? <Text color="textMuted">{repo.description}</Text> : null}
        <View style={styles.pills}>
          <Pill label={repo.is_private ? 'Private' : 'Public'} icon={repo.is_private ? 'lock' : 'people'} />
          {repo.language ? <Pill label={repo.language} icon="code" /> : null}
          {repo.parent ? <Pill label="Fork" icon="fork" tone="info" /> : null}
          {repo.size ? <Pill label={fileSize(repo.size)} /> : null}
        </View>
      </View>

      <Section>
        {repo.parent ? (
          <Row title="Forked from" subtitle={repo.parent.full_name} leading="fork" href={links.repo(repoCoords(repo.parent))} />
        ) : null}
        {repo.project ? (
          <Row title="Project" subtitle={repo.project.name} leading="project" href={links.project(id.workspace, repo.project.key)} />
        ) : null}
        <Row title="Default branch" subtitle={main} leading="branch" href={empty ? undefined : links.branches(id)} />
      </Section>

      {empty ? (
        <EmptyRepository id={id} url={ssh ?? https ?? ''} branch={main} copied={copied} copy={copy} />
      ) : (
        <Section title="Latest commit">
          {head.data ? (
            <LatestCommit id={id} commit={head.data.target} />
          ) : head.error ? (
            <InlineError error={head.error} onRetry={() => void head.refetch()} />
          ) : (
            <Loading />
          )}
        </Section>
      )}

      <Section>
        {empty ? null : <Row title="Source" leading="code" href={links.source(id)} />}
        {empty ? null : <Row title="Commits" leading="commit" href={links.commits(id)} />}
        <Row title="Branches" leading="branch" href={links.branches(id)} />
        <Row title="Tags" leading="tag" href={links.tags(id)} />
        <Row title="Downloads" leading="download" href={links.downloads(id)} />
      </Section>

      <Section>
        <Row title="Pull requests" leading="pullRequest" href={links.pullRequests(id)} />
        <Row title="Pipelines" leading="pipeline" href={links.pipelines(id)} />
        <Row title="Deployments" leading="deploy" href={links.deployments(id)} />
      </Section>

      <Section title="Clone">
        {https ? <CopyRow title="HTTPS URL" text={https} copied={copied === 'https'} onCopy={() => void copy('https', https)} /> : null}
        {ssh ? <CopyRow title="SSH URL" text={ssh} copied={copied === 'ssh'} onCopy={() => void copy('ssh', ssh)} /> : null}
        <Row
          title="Share link"
          leading="share"
          onPress={() => void Share.share({ url: web, message: web }).catch((e) => showError("Couldn't share", e))}
        />
        <Row
          title="Open in browser"
          leading="external"
          onPress={() => void WebBrowser.openBrowserAsync(web).catch((e) => showError("Couldn't open the browser", e))}
        />
      </Section>

      <Section>
        <Row title="Forks" leading="fork" href={{ pathname: '/repo/[workspace]/[repo]/forks', params: { ...id } }} />
        <Row title="Watchers" leading="people" href={{ pathname: '/repo/[workspace]/[repo]/watchers', params: { ...id } }} />
        <Row title="Edit details" leading="edit" href={{ pathname: '/repo/[workspace]/[repo]/edit', params: { ...id } }} />
        <Row title="Repository settings" leading="settings" href={links.repoSettings(id)} />
      </Section>

      {head.data ? <Readme id={id} hash={head.data.target.hash} branch={main} /> : null}
    </>
  );
}

function LatestCommit({ id, commit }: { id: RepoRef; commit: Commit }) {
  const statuses = useApiQuery([...repoKey(id), 'statuses', commit.hash], (client, signal) =>
    client.getAll<CommitStatus>(`${repoPath(id)}/commit/${commit.hash}/statuses`, { query: { pagelen: 100 }, signal }),
  );
  const state = overallBuildState(statuses.data ?? []);
  return (
    <>
      <CommitRow repo={id} commit={commit} />
      {state ? (
        <Row title="Builds" leading="pipeline" trailing={<BuildStatusPill state={state} />} href={links.commit(id, commit.hash)} />
      ) : null}
    </>
  );
}

function EmptyRepository({
  id,
  url,
  branch,
  copied,
  copy,
}: {
  id: RepoRef;
  url: string;
  branch: string;
  copied: string | null;
  copy: (key: string, text: string) => Promise<void>;
}) {
  const existing = `git remote add origin ${url}\ngit push -u origin ${branch}`;
  const fresh = `git clone ${url}\ncd ${id.repo}\necho "# ${id.repo}" > README.md\ngit add README.md\ngit commit -m "Add README"\ngit push -u origin ${branch}`;
  return (
    <Section title="This repository is empty" footer="Push your first commit from a computer, or add a README here.">
      <CopyRow title="Push an existing repository" text={existing} copied={copied === 'existing'} onCopy={() => void copy('existing', existing)} />
      <CopyRow title="Start a new one" text={fresh} copied={copied === 'fresh'} onCopy={() => void copy('fresh', fresh)} />
      <Row
        title="Add a README"
        leading="add"
        onPress={() => router.push({ pathname: '/repo/[workspace]/[repo]/edit-file', params: { ...id, path: '', dir: '', new: 'README.md' } })}
      />
    </Section>
  );
}

function Readme({ id, hash, branch }: { id: RepoRef; hash: string; branch: string }) {
  const readme = useApiQuery([...repoKey(id), 'readme', hash], async (client, signal) => {
    const entries = await client.getAll<TreeEntry>(directoryPath(id, hash), { query: { pagelen: 100 }, signal });
    const files = entries.filter((e) => e.type === 'commit_file');
    const found = findReadme(files.map((f) => f.path));
    if (!found) return null;
    const size = files.find((f) => f.path === found)?.size ?? 0;
    return { path: found, content: size > MAX_INLINE_BYTES ? null : await client.getText(srcPath(id, hash, found), { signal }) };
  });
  if (readme.data === null) return null;
  if (!readme.data) return readme.error ? <InlineError error={readme.error} onRetry={() => void readme.refetch()} /> : <Loading />;
  const { path, content } = readme.data;
  return (
    <Section title={path}>
      {content === null ? (
        <Row title="Too large to show here" subtitle="Open the file" leading="file" href={links.file(id, path, branch)} />
      ) : (
        <View style={styles.readme}>
          {isMarkdown(path) ? <Markdown content={content} repo={{ ...id, ref: branch, path }} /> : <Text selectable>{content}</Text>}
        </View>
      )}
    </Section>
  );
}

const styles = StyleSheet.create({
  header: { gap: space.sm },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  readme: { padding: space.lg },
});
