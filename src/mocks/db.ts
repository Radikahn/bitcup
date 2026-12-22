import type { Account, Branch, Commit, CommitStatus, Project, Repository, Workspace } from '@/api/models';
import { daysAgo, hoursAgo } from './clock';
import { MockGit, type MockCommit } from './git';
import { fail } from './server';
import { seedRepositories } from './seed';

const API = 'https://api.bitbucket.org/2.0';
const WEB = 'https://bitbucket.org';

const uuidFor = (n: number) => `{00000000-0000-4000-8000-${String(n).padStart(12, '0')}}`;

export interface MockRepo {
  /** A new fork, refused until it has been asked for once. */
  copying?: boolean;
  data: Repository;
  git: MockGit;
}

/** Core demo state: people, workspaces, projects and repositories. Features keep their own maps. */
export class MockDb {
  private nextUuid = 1;
  uuid = () => uuidFor(this.nextUuid++);

  accounts = new Map<string, Account>();
  workspaces = new Map<string, Workspace>();
  projects = new Map<string, Project[]>();
  /** Keyed by "workspace/slug". */
  repos = new Map<string, MockRepo>();
  /** Build results by commit hash, shared by commits and pull requests. */
  statuses = new Map<string, CommitStatus[]>();
  /** Username of the signed-in demo user. */
  readonly me = 'sam';

  constructor() {
    for (const [username, name] of [
      ['sam', 'Sam Rivera'],
      ['priya', 'Priya Natarajan'],
      ['jonas', 'Jonas Lindqvist'],
      ['mei', 'Mei Tanaka'],
      ['devbot', 'Release Bot'],
    ]) {
      this.accounts.set(username, {
        type: username === 'devbot' ? 'app_user' : 'user',
        uuid: this.uuid(),
        display_name: name,
        nickname: username,
        account_id: `demo:${username}`,
        created_on: daysAgo(900),
        links: { html: { href: `${WEB}/${username}` } }, // no avatar link: the app draws initials
      });
    }
    for (const [slug, name] of [
      ['northwind', 'Northwind Goods'],
      ['sam-rivera', 'Sam Rivera'],
    ]) {
      this.workspaces.set(slug, {
        type: 'workspace',
        uuid: this.uuid(),
        slug,
        name,
        is_private: true,
        links: { html: { href: `${WEB}/${slug}` } },
      });
    }
    seedRepositories(this);
  }

  account(username: string): Account {
    const account = this.accounts.get(username);
    if (!account) throw new Error(`No demo account "${username}"`);
    return account;
  }
  /** Accepts a username, uuid, account id or "me", like the real API's {selected_user}. */
  findAccount(id: string): Account {
    if (id === 'me') return this.account(this.me);
    const found = this.accounts.get(id) ?? [...this.accounts.values()].find((a) => a.uuid === id || a.account_id === id);
    if (!found) throw fail(404, `${id} is not a user`);
    return found;
  }

  workspace(idOrSlug: string): Workspace {
    const found = this.workspaces.get(idOrSlug) ?? [...this.workspaces.values()].find((w) => w.uuid === idOrSlug);
    if (!found) throw fail(404, `No workspace with identifier '${idOrSlug}'.`);
    return found;
  }

  /** Looks up the repo named by a request's {workspace} and {repo_slug}. */
  repo(params: Record<string, string>): MockRepo {
    const { slug } = this.workspace(params.workspace);
    const found =
      this.repos.get(`${slug}/${params.repo_slug}`) ?? [...this.repos.values()].find((r) => r.data.uuid === params.repo_slug);
    if (!found) throw fail(404, `Repository ${params.workspace}/${params.repo_slug} not found`);
    return found;
  }

  addProject(workspace: string, key: string, name: string, description = ''): Project {
    const project: Project = {
      type: 'project',
      uuid: this.uuid(),
      key,
      name,
      description,
      is_private: true,
      created_on: daysAgo(600),
      updated_on: daysAgo(20),
      links: { html: { href: `${WEB}/${workspace}/workspace/projects/${key}` } },
    };
    this.projects.set(workspace, [...(this.projects.get(workspace) ?? []), project]);
    return project;
  }

  addRepo(workspace: string, slug: string, fields: Partial<Repository> = {}): MockRepo {
    const full_name = `${workspace}/${slug}`;
    const repo: MockRepo = {
      git: new MockGit(full_name),
      data: {
        type: 'repository',
        uuid: this.uuid(),
        full_name,
        name: slug,
        slug,
        description: '',
        is_private: true,
        language: '',
        size: 48_000,
        fork_policy: 'no_public_forks',
        created_on: daysAgo(400),
        updated_on: hoursAgo(1),
        mainbranch: null,
        workspace: this.workspace(workspace),
        owner: this.account(this.me),
        links: {
          self: { href: `${API}/repositories/${full_name}` },
          html: { href: `${WEB}/${full_name}` },
          clone: [
            { name: 'https', href: `https://sam@bitbucket.org/${full_name}.git` },
            { name: 'ssh', href: `git@ssh.bitbucket.org:${full_name}.git` },
          ],
        },
        ...fields,
      },
    };
    this.repos.set(full_name, repo);
    return repo;
  }

  /** Resolves a ref or throws Bitbucket's 404. */
  commitAt(repo: MockRepo, ref: string): MockCommit {
    const commit = repo.git.resolve(ref);
    if (!commit) throw fail(404, `Commit not found: ${ref}`);
    return commit;
  }

  toCommit(repo: MockRepo, commit: MockCommit): Commit {
    const user = this.account(commit.author);
    return {
      type: 'commit',
      hash: commit.hash,
      date: commit.date,
      message: commit.message,
      author: { raw: `${user.display_name} <${user.nickname}@example.com>`, user },
      parents: commit.parents.map((hash) => ({ type: 'commit', hash })),
      summary: { raw: commit.message, markup: 'markdown' },
      rendered: { message: { raw: commit.message, markup: 'markdown' } },
      repository: { full_name: repo.data.full_name, name: repo.data.name, uuid: repo.data.uuid, type: 'repository' } as Repository,
    };
  }

  toBranch(repo: MockRepo, name: string): Branch {
    return {
      type: 'branch',
      name,
      target: this.toCommit(repo, this.commitAt(repo, name)),
      merge_strategies: ['merge_commit', 'squash', 'fast_forward'],
      default_merge_strategy: 'merge_commit',
    };
  }
}
