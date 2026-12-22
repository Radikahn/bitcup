import type { UseQueryResult } from '@tanstack/react-query';
import type { ReactNode } from 'react';

import type { ApiError } from '@/api/errors';
import { repoCoords, type PullRequest } from '@/api/models';
import { coverage, PullRequestRow, useMyPullRequests, usePullRequestsToReview } from '@/features/pull-requests';
import { plural, timeAgo } from '@/lib/format';
import { links } from '@/lib/links';
import { BuildStatusPill, EmptyState, ErrorState, InlineError, Loading, Row, Screen, Section, Text, type IconName } from '@/ui';
import { useCurrentWorkspace, WorkspaceMenu } from '@/workspace/current-workspace';
import { useWorkspaceDetails } from './api';
import { useRecentPipelines, useRecentRepositories, type HomePipeline } from './home-data';
import { RepositoryRow } from './rows';

/** Rows per section. The Pull requests tab has the rest. */
const SHOWN = 5;

export function HomeScreen() {
  const { workspace, query } = useCurrentWorkspace();
  return (
    <>
      <WorkspaceMenu />
      {workspace ? (
        <Dashboard key={workspace} workspace={workspace} />
      ) : (
        <Screen onRefresh={query.refetch}>
          {query.isPending ? (
            <Loading />
          ) : query.error ? (
            <ErrorState error={query.error} onRetry={() => void query.refetch()} />
          ) : (
            <EmptyState icon="workspace" title="No workspaces" message="Create or join a workspace on bitbucket.org, then pull to refresh." />
          )}
        </Screen>
      )}
    </>
  );
}

function Dashboard({ workspace }: { workspace: string }) {
  const details = useWorkspaceDetails(workspace);
  const repos = useRecentRepositories(workspace);
  const reviews = usePullRequestsToReview(workspace);
  const mine = useMyPullRequests(workspace);
  const pipelines = useRecentPipelines(workspace, repos.data);

  // Without repositories there is nothing to check, so their failure is the dependants' failure.
  const needsRepos = <T,>(query: UseQueryResult<T, ApiError>) => ({
    data: query.data,
    error: repos.data ? query.error : repos.error,
    refetch: repos.data ? query.refetch : repos.refetch,
  });

  return (
    <Screen
      onRefresh={async () => {
        await repos.refetch();
        await Promise.all([details.refetch(), reviews.refetch(), mine.refetch(), pipelines.refetch()]);
      }}>
      <Section>
        <Row leading="workspace" title={details.data?.name ?? workspace} subtitle="Projects, members and snippets" href={links.workspace(workspace)} />
      </Section>

      <HomeSection
        title="Waiting for your review"
        query={reviews}
        count={reviews.data?.pullRequests.length}
        empty={{ icon: 'approved', title: 'All clear', message: 'Nothing is waiting for your review.' }}
        footer={reviews.data && coverage(reviews.data)}>
        {pullRequestRows(reviews.data?.pullRequests)}
      </HomeSection>

      <HomeSection
        title="Your pull requests"
        query={mine}
        count={mine.data && mine.items.length}
        empty={{ icon: 'pullRequest', title: 'No open pull requests' }}>
        {pullRequestRows(mine.items)}
      </HomeSection>

      <HomeSection
        title="Recent pipelines"
        query={needsRepos(pipelines)}
        count={pipelines.data?.items.length}
        failed={pipelines.data?.failed}
        empty={{ icon: 'pipeline', title: 'No recent pipelines' }}>
        {pipelines.data?.items.map((p) => <PipelineRow key={p.uuid} pipeline={p} />)}
      </HomeSection>

      <HomeSection
        title="Recently updated"
        query={repos}
        count={repos.data?.length}
        empty={{ icon: 'repository', title: 'No repositories yet' }}>
        {repos.data?.slice(0, 5).map((repo) => <RepositoryRow key={repo.uuid} repo={repo} />)}
      </HomeSection>
    </Screen>
  );
}

/** A list, not a component, because Section draws a separator per child. */
function pullRequestRows(pullRequests: PullRequest[] = []) {
  const rows = pullRequests.slice(0, SHOWN).map((pr) => <PullRequestRow key={`${pr.destination.repository?.full_name}#${pr.id}`} pr={pr} showRepo />);
  return pullRequests.length > SHOWN ? [...rows, <Row key="all" title="See all" leading="pullRequest" href="/pull-requests" />] : rows;
}

function HomeSection({
  title,
  query,
  count,
  failed,
  empty,
  footer,
  children,
}: {
  title: string;
  query: Pick<UseQueryResult<unknown, ApiError>, 'data' | 'error' | 'refetch'>;
  count: number | undefined;
  failed?: number;
  empty: { icon: IconName; title: string; message?: string };
  footer?: string;
  children: ReactNode;
}) {
  const retry = () => void query.refetch();
  return (
    <Section title={title} footer={footer}>
      {query.data === undefined ? (
        query.error ? (
          <InlineError error={query.error} onRetry={retry} />
        ) : (
          <Loading label={`Loading ${title.toLowerCase()}`} />
        )
      ) : count ? (
        children
      ) : (
        <Row leading={empty.icon} title={empty.title} subtitle={empty.message} />
      )}
      {failed ? (
        <InlineError error={new Error(`Couldn't check ${plural(failed, 'repository', 'repositories')}.`)} onRetry={retry} />
      ) : query.data !== undefined && query.error ? (
        <InlineError error={query.error} onRetry={retry} />
      ) : null}
    </Section>
  );
}

function pipelineState({ state }: HomePipeline) {
  if (state.name === 'COMPLETED') {
    const result = state.result?.name;
    return result === 'SUCCESSFUL' ? 'SUCCESSFUL' : result === 'STOPPED' ? 'STOPPED' : 'FAILED';
  }
  return state.stage?.name === 'PAUSED' ? 'STOPPED' : 'INPROGRESS';
}

function PipelineRow({ pipeline }: { pipeline: HomePipeline }) {
  return (
    <Row
      leading="pipeline"
      title={`${pipeline.repository.name} #${pipeline.build_number}`}
      subtitle={[pipeline.target?.ref_name, timeAgo(pipeline.created_on)].filter(Boolean).join(' · ')}
      trailing={pipeline.state.stage?.name === 'PAUSED' ? <Text variant="caption" color="textMuted">Paused</Text> : <BuildStatusPill state={pipelineState(pipeline)} />}
      href={links.pipeline(repoCoords(pipeline.repository), pipeline.uuid)}
    />
  );
}
