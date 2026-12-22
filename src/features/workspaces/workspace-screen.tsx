import { router, Stack, useLocalSearchParams } from 'expo-router';

import { timeAgo } from '@/lib/format';
import { links } from '@/lib/links';
import { Icon, QueryScreen, Row, Section } from '@/ui';
import { useCurrentWorkspace } from '@/workspace/current-workspace';
import { useWorkspaceDetails } from './api';
import { routes } from './routes';

export function WorkspaceScreen() {
  const { workspace } = useLocalSearchParams<{ workspace: string }>();
  const { workspaces, select } = useCurrentWorkspace();
  const details = useWorkspaceDetails(workspace);
  const isAdmin = workspaces.find((w) => w.workspace.slug === workspace)?.administrator;

  return (
    <>
      <Stack.Screen options={{ title: details.data?.name ?? workspace }} />
      <QueryScreen query={details}>
        {(data) => (
          <>
            <Section footer={data.created_on ? `Created ${timeAgo(data.created_on)}` : undefined}>
              <Row leading="workspace" title={data.name ?? data.slug} subtitle={`${data.slug} · ${data.is_private === false ? 'Public' : 'Private'}`} />
            </Section>
            <Section>
              <Row leading="project" title="Projects" href={routes.projects(workspace)} />
              <Row leading="people" title="Members" href={routes.members(workspace)} />
              <Row leading="snippet" title="Snippets" href={links.snippets(workspace)} />
              {isAdmin ? <Row leading="settings" title="Workspace settings" href={links.workspaceSettings(workspace)} /> : null}
            </Section>
            {workspaces.length > 1 ? (
              <Section title="Switch workspace" footer="Home, repositories and search show the selected workspace.">
                {workspaces.map(({ workspace: w }) => (
                  <WorkspaceChoice
                    key={w.uuid}
                    slug={w.slug}
                    selected={w.slug === workspace}
                    onPress={() => {
                      select(w.slug);
                      router.setParams({ workspace: w.slug });
                    }}
                  />
                ))}
              </Section>
            ) : null}
          </>
        )}
      </QueryScreen>
    </>
  );
}

function WorkspaceChoice({ slug, selected, onPress }: { slug: string; selected: boolean; onPress: () => void }) {
  const name = useWorkspaceDetails(slug).data?.name ?? slug;
  return (
    <Row
      leading="workspace"
      title={name}
      subtitle={slug}
      trailing={selected ? <Icon name="check" color="accent" /> : null}
      accessibilityLabel={selected ? `${name}, selected` : `Switch to ${name}`}
      onPress={onPress}
    />
  );
}
