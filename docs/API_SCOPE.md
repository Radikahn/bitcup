# What BitCup covers

Bitbucket Cloud REST API 2.0, from `spec/bitbucket.swagger.json` (December 2026). Each area has one owning
feature, which owns its routes, its `src/features` folder and its `src/mocks` file.

| Feature | Covers | Spec tags |
| --- | --- | --- |
| Accounts | API token and OAuth sign-in, several accounts, demo mode, settings tab, about and licences | Users |
| Code rendering | Markdown, syntax highlighting, diffs, comment threads and composer | – |
| Repositories | List, overview, create, edit, delete, fork; source browser, file view, edit and history; commits, commit comments and statuses; compare; branches, tags, downloads, watchers | Repositories, Source, Commits, Refs, Commit statuses, Downloads |
| Pull requests | My and repo lists, create, edit, review, inline comments, tasks, activity, conflicts, merge checks, merge, merge queues, decline | Pullrequests, Merge queues |
| Pipelines | List, detail, live logs, run, stop, rerun, test and code-insight reports, schedules, variables, caches, runners, deployments and environments | Pipelines, Deployments, Reports |
| Workspaces | Home, workspaces, projects, members, code search, snippets | Workspaces, Projects, Snippets, codesearch |
| Administration | Repo, project and workspace permissions, branch restrictions, branching model, default reviewers, deploy keys, webhooks, inheritance; personal SSH and GPG keys | Branch restrictions, Branching model, Webhooks, SSH, GPG |

## Not possible through the API

- **Issues and wikis.** The issue tracker endpoints are gone from the API; wikis were never in it.
- **Notifications.** There is no notifications endpoint, and push would need a server holding users' webhooks. Home
  builds an equivalent from pull requests awaiting review and recent pipelines.
- **Creating accounts or workspaces**, billing, 2FA and API token management: bitbucket.org only.
- **Pull request drafts of review comments** beyond the `pending` flag; **AI features** (Rovo Dev, agentic pipelines).

## Left out on purpose

- Connect add-on endpoints (`/addon`), application properties, and OIDC metadata: for apps, not people.
- Uploading builds, reports, annotations and test results: written by CI, read-only here.
- Everything the spec marks deprecated.

## Changes since most Bitbucket documentation was written

| Was | Now |
| --- | --- |
| App passwords | Removed in 2026. API tokens (email + token, or Bearer) and OAuth |
| `GET /repositories`, `/workspaces`, `/user/permissions/…` | `GET /user/workspaces`, then per-workspace endpoints |
| `GET /pullrequests/{user}` | `GET /workspaces/{workspace}/pullrequests/{user}` |
| `GET /workspaces/{ws}/search/code` | Removed 15 November 2026. `POST /workspaces/{ws}/codesearch`, cursor paging |
| OAuth implicit grant | Removed. Refresh tokens now rotate on every use |
| `pipeline:variable` for environments | Changing deployment environments needs `repository:admin` from 29 January 2027 |
| – | New: `GET …/pullrequests/{id}/mergeability/checks` (November 2026), merge queues |
