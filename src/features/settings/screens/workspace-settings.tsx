import { Stack, type Href } from 'expo-router';

import { path } from '@/api/client';
import { usePagedQuery } from '@/api/hooks';
import type { Project } from '@/api/models';
import { links } from '@/lib/links';
import { EmptyState, ErrorState, Loading, Row, Screen, Section } from '@/ui';
import { useCurrentWorkspace } from '@/workspace/current-workspace';
import { More } from '../components';
import { NeedsAdmin } from '../gate';
import { settingsHref, useScope } from '../scope';

export default function WorkspaceSettings() {
  const scope = useScope();
  const { workspaces, query } = useCurrentWorkspace();
  const projects = usePagedQuery<Project>(['projects', scope.workspace], path`/workspaces/${scope.workspace}/projects`, { pagelen: 50 });
  const isAdmin = workspaces.find((w) => w.workspace.slug === scope.workspace)?.administrator;
  return (
    <>
      <Stack.Screen options={{ title: 'Workspace settings' }} />
      <Screen>
        {query.isPending ? (
          <Loading />
        ) : query.error ? (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        ) : !isAdmin ? (
          <NeedsAdmin scope={scope} />
        ) : (
          <>
            <Section title="Automation">
              <Row title="Webhooks" leading="webhook" href={settingsHref(scope, 'webhooks')} />
              {/* The Pipelines feature owns this screen. */}
              <Row title="Pipelines settings" leading="pipeline" href={`${links.workspaceSettings(scope.workspace) as string}/pipelines` as Href} />
            </Section>
            <Section title="Project settings" footer="Permissions, access keys, branching model and default reviewers.">
              {projects.items.map((project) => (
                <Row key={project.key} title={project.name} subtitle={project.key} leading="project" href={links.projectSettings(scope.workspace, project.key)} />
              ))}
            </Section>
            <More result={projects} />
            {!projects.isPending && !projects.isError && !projects.items.length ? <EmptyState title="No projects" /> : null}
          </>
        )}
      </Screen>
    </>
  );
}
