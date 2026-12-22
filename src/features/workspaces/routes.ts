/** Destinations only this feature links to. Ones other features need are in `@/lib/links`. */
import type { Href } from 'expo-router';

const e = encodeURIComponent;
const ws = (workspace: string) => `/workspace/${e(workspace)}`;
const snippet = (workspace: string, id: string) => `${ws(workspace)}/snippets/${e(id)}`;

export const routes = {
  projects: (workspace: string) => `${ws(workspace)}/projects` as Href,
  newProject: (workspace: string) => `${ws(workspace)}/projects/new` as Href,
  editProject: (workspace: string, key: string) => `${ws(workspace)}/projects/${e(key)}/edit` as Href,
  members: (workspace: string) => `${ws(workspace)}/members` as Href,
  newSnippet: (workspace: string) => `${ws(workspace)}/snippets/new` as Href,
  editSnippet: (workspace: string, id: string) => `${snippet(workspace, id)}/edit` as Href,
  snippetHistory: (workspace: string, id: string) => `${snippet(workspace, id)}/history` as Href,
  snippetRevision: (workspace: string, id: string, revision: string) => `${snippet(workspace, id)}?revision=${e(revision)}` as Href,
  snippetFile: (workspace: string, id: string, name: string, href: string) =>
    `${snippet(workspace, id)}/file?name=${e(name)}&href=${e(href)}` as Href,
};
