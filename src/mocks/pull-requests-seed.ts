import type { CommitStatus } from '@/api/models';
import { daysAgo, hoursAgo, minutesAgo } from './clock';
import type { MockDb, MockRepo } from './db';
import { comment, task, updateEvent, type MockPullRequest, type PullRequestStore } from './pull-requests-state';

/** The demo's reviews in progress and recent history. Branches not made by seed.ts are created here. */
export function seedPullRequests(db: MockDb, state: PullRequestStore) {
  const web = db.repo({ workspace: 'northwind', repo_slug: 'storefront-web' });
  const api = db.repo({ workspace: 'northwind', repo_slug: 'payments-api' });
  const infra = db.repo({ workspace: 'northwind', repo_slug: 'infrastructure' });

  state.rules.set('northwind/storefront-web', { enforced: true, approvals: 1, noFailedBuilds: true, tasksResolved: true, noChangesRequested: true });
  state.rules.set('northwind/payments-api', { enforced: false, approvals: 2, tasksResolved: true });
  state.queues.set('northwind/infrastructure', { uuid: db.uuid().slice(1, -1), name: 'production', state: 'ACTIVE' });
  state.defaultReviewers.set('northwind/storefront-web', ['priya', 'jonas', 'sam']);
  state.defaultReviewers.set('northwind/payments-api', ['jonas', 'mei']);

  const approve = (pr: MockPullRequest, who: string, on: string) => {
    pr.verdicts.set(who, { state: 'approved', on });
    pr.events.push({ approval: { date: on, user: db.account(who) } });
  };
  const requestChanges = (pr: MockPullRequest, who: string, on: string) => {
    pr.verdicts.set(who, { state: 'changes_requested', on });
    pr.events.push({ changes_requested: { date: on, user: db.account(who) } });
  };
  const say = (pr: MockPullRequest, who: string, raw: string, on: string, extra: Parameters<typeof comment>[3] = {}) => {
    const added = comment(state, db.account(who), raw, extra, on);
    pr.comments.push(added);
    if (who !== pr.author && !pr.verdicts.has(who)) pr.verdicts.set(who, { state: null, on });
    return added;
  };
  const build = (repo: MockRepo, ref: string, result: Pick<CommitStatus, 'state' | 'name' | 'description'>, on: string, number: number) => {
    const { hash } = db.commitAt(repo, ref);
    const status: CommitStatus = {
      type: 'build',
      key: `pipeline-${number}`,
      url: `https://bitbucket.org/${repo.data.full_name}/pipelines/results/${number}`,
      created_on: on,
      updated_on: on,
      ...result,
    };
    state.statuses.set(hash, [...(state.statuses.get(hash) ?? []), status]);
  };
  /** History: a pull request whose commits are already on the main branch. */
  const merged = (repo: MockRepo, message: string, fields: { title: string; author: string; source: string; by: string; approvers: string[]; description?: string }) => {
    const commit = repo.git.log('main').find((c) => c.message.startsWith(message))!;
    const pr = state.add(repo, {
      title: fields.title,
      description: fields.description,
      author: fields.author,
      source: fields.source,
      destination: 'main',
      reviewers: fields.approvers,
      createdOn: commit.date,
      closeSourceBranch: true,
      frozen: { source: commit.hash, destination: commit.parents[0] },
    });
    for (const who of fields.approvers) approve(pr, who, commit.date);
    Object.assign(pr, { state: 'MERGED', closedBy: fields.by, closedOn: commit.date, mergeCommit: commit.hash });
    pr.events.push({ update: updateEvent(db, pr, fields.by, commit.date, { status: { old: 'open', new: 'fulfilled' } }) });
    return pr;
  };

  merged(web, 'Add money formatting helpers', {
    title: 'Add money formatting helpers',
    description: 'Every price is an integer in minor units until it is displayed.',
    author: 'sam',
    source: 'feature/money',
    by: 'sam',
    approvers: ['priya'],
  });
  merged(web, 'Add cart reducer', { title: 'Add cart reducer', author: 'jonas', source: 'feature/cart', by: 'jonas', approvers: ['priya', 'sam'] });

  // Declined: the branch is still there, so its diff works.
  web.git.createBranch('experiment/global-store', 'v1.0.0');
  web.git.commit('experiment/global-store', { 'src/store.ts': 'export const store = { cart: [], user: null };\n' }, {
    message: 'Try a single global store',
    author: 'jonas',
    date: daysAgo(22),
  });
  const declined = state.add(web, {
    title: 'Move all state into a global store',
    description: 'An experiment. The cart reducer would become one slice of it.',
    author: 'jonas',
    source: 'experiment/global-store',
    destination: 'main',
    reviewers: ['priya', 'mei'],
    createdOn: daysAgo(21),
  });
  say(declined, 'priya', "I'd rather keep state next to the components that use it. What problem does this solve today?", daysAgo(20));
  Object.assign(declined, {
    state: 'DECLINED',
    closedBy: 'jonas',
    closedOn: daysAgo(19),
    updatedOn: daysAgo(19),
    reason: 'Local reducers are working well. Revisit if we need offline sync.',
    frozen: { source: web.git.branches.get('experiment/global-store')!, destination: web.git.resolve('v1.0.0')!.hash },
  });
  declined.events.push({ update: updateEvent(db, declined, 'jonas', daysAgo(19), { status: { old: 'open', new: 'rejected' } }) });

  merged(web, 'Document local setup', { title: 'Document local setup', author: 'mei', source: 'docs/local-setup', by: 'mei', approvers: ['sam'] });

  // Waiting for the demo user, with discussion, tasks and a failing build.
  const discounts = state.add(web, {
    title: 'Apply discounts when totalling the cart',
    description:
      'Adds percentage and fixed discounts, and applies them in `total()`.\n\n- Fixed discounts come off first, then percentages\n- The total never goes below zero\n\nThe UI for entering a code comes in a follow-up.',
    author: 'priya',
    source: 'feature/cart-discounts',
    destination: 'main',
    reviewers: ['sam', 'jonas'],
    createdOn: hoursAgo(29),
  });
  const rounding = say(
    discounts,
    'jonas',
    'Rounding once at the end means two 12.5% discounts differ from one 25% one. Is that what finance expects?',
    hoursAgo(20),
    { inline: { path: 'src/cart/discounts.ts', from: null, to: 10, start_from: null, start_to: null } },
  );
  say(discounts, 'priya', 'Yes, they compound. I’ll add a test that pins it down.', hoursAgo(19), { inline: rounding.inline, parent: { id: rounding.id } });
  const naming = say(discounts, 'jonas', 'Nice split between `subtotal` and `total`.', hoursAgo(19), {
    inline: { path: 'src/cart/cart.ts', from: null, to: 26, start_from: null, start_to: null },
  });
  naming.resolution = { user: db.account('priya'), created_on: hoursAgo(18) };
  say(discounts, 'jonas', 'Looks close. I’d like the compounding test before this goes in.', hoursAgo(18));
  discounts.tasks.push(
    task(state, db.account('jonas'), 'Add a test for two percentage discounts', hoursAgo(18), { comment: { id: rounding.id } }),
    task(state, db.account('priya'), 'Check the wording with support', hoursAgo(17), { state: 'RESOLVED', resolved_on: hoursAgo(6), resolved_by: db.account('priya') }),
  );
  requestChanges(discounts, 'jonas', hoursAgo(18));
  discounts.events.push({ update: updateEvent(db, discounts, 'priya', hoursAgo(5), {}) });
  discounts.updatedOn = hoursAgo(5);
  build(web, 'feature/cart-discounts', { state: 'FAILED', name: 'Test', description: '1 of 14 tests failed' }, hoursAgo(5), 41);
  build(web, 'feature/cart-discounts', { state: 'SUCCESSFUL', name: 'Lint', description: 'No problems' }, hoursAgo(5), 41);

  // The demo user's own, approved and ready to merge.
  const money = state.add(web, {
    title: 'Round half to even when converting currencies',
    description: 'Converting many small amounts drifted upwards because `Math.round` always rounds halves up.\n\nThis uses banker’s rounding instead.',
    author: 'sam',
    source: 'fix/currency-rounding',
    destination: 'main',
    reviewers: ['priya', 'mei'],
    createdOn: hoursAgo(9),
    closeSourceBranch: true,
  });
  say(money, 'priya', 'Good catch. Finance will be happy.', hoursAgo(3));
  approve(money, 'priya', hoursAgo(3));
  money.updatedOn = hoursAgo(3);
  build(web, 'fix/currency-rounding', { state: 'SUCCESSFUL', name: 'Test', description: '14 tests passed' }, hoursAgo(8), 40);

  web.git.createBranch('feature/gift-cards', 'main');
  web.git.commit('feature/gift-cards', { 'src/cart/gift-cards.ts': GIFT_CARDS }, { message: 'Sketch gift card redemption', author: 'sam', date: minutesAgo(50) });
  state.add(web, {
    title: 'Redeem gift cards at checkout',
    description: 'Not ready yet: balances are still stubbed.\n\n- [x] Validate codes\n- [ ] Fetch balances\n- [ ] Partial redemption',
    author: 'sam',
    source: 'feature/gift-cards',
    destination: 'main',
    draft: true,
    createdOn: minutesAgo(45),
  });
  build(web, 'feature/gift-cards', { state: 'INPROGRESS', name: 'Test', description: 'Running' }, minutesAgo(2), 42);

  // Edits a file that main has changed since.
  web.git.createBranch('docs/contributing', 'v1.0.0');
  const readme = web.git.resolve('v1.0.0')!.tree['README.md'];
  web.git.commit('docs/contributing', { 'README.md': `${readme}\n## Contributing\n\nOpen a pull request against \`main\`.\n` }, {
    message: 'Explain how to contribute',
    author: 'mei',
    date: daysAgo(4),
  });
  const docs = state.add(web, {
    title: 'Explain how to contribute',
    author: 'mei',
    source: 'docs/contributing',
    destination: 'main',
    reviewers: ['priya'],
    createdOn: daysAgo(4),
  });
  approve(docs, 'priya', daysAgo(3));
  docs.updatedOn = daysAgo(3);

  // A branch with no pull request yet, for trying out "New pull request".
  web.git.createBranch('chore/faster-builds', 'main');
  web.git.commit('chore/faster-builds', { 'package.json': web.git.resolve('main')!.tree['package.json'].replace('"vite build"', '"vite build --minify oxc"') }, {
    message: 'Minify with Oxc\n\nCuts the production build from 21s to 9s.',
    author: 'sam',
    date: minutesAgo(90),
  });

  merged(api, 'Support partial refunds', { title: 'Support partial refunds', author: 'mei', source: 'feature/partial-refunds', by: 'mei', approvers: ['jonas', 'sam'] });
  const keys = state.add(api, {
    title: 'Require idempotency keys on charges',
    description: 'A retried request now returns the original charge instead of charging twice.',
    author: 'jonas',
    source: 'feature/idempotency-keys',
    destination: 'main',
    reviewers: ['sam', 'mei'],
    createdOn: hoursAgo(4),
  });
  approve(keys, 'mei', hoursAgo(2));
  keys.updatedOn = hoursAgo(2);
  build(api, 'feature/idempotency-keys', { state: 'SUCCESSFUL', name: 'Build and test', description: 'All checks passed' }, hoursAgo(4), 87);

  // Merges here go through a queue.
  infra.git.createBranch('chore/tag-owners', 'main');
  infra.git.commit('chore/tag-owners', { 'production/main.tf': infra.git.resolve('main')!.tree['production/main.tf'].replace('Name = "production"', 'Name  = "production"\n    Owner = "platform"') }, {
    message: 'Tag the production network with its owner',
    author: 'sam',
    date: daysAgo(1),
  });
  const tags = state.add(infra, {
    title: 'Tag the production network with its owner',
    author: 'sam',
    source: 'chore/tag-owners',
    destination: 'main',
    reviewers: ['mei'],
    createdOn: daysAgo(1),
  });
  approve(tags, 'mei', hoursAgo(22));
  tags.updatedOn = hoursAgo(22);
}

const GIFT_CARDS = `export interface GiftCard {
  code: string;
  balance: number;
}

const CODE = /^NW-[A-Z0-9]{4}-[A-Z0-9]{4}$/;

export const isValidCode = (code: string) => CODE.test(code.trim().toUpperCase());

export async function fetchBalance(code: string): Promise<GiftCard> {
  return { code, balance: 5_000 }; // stubbed until the API is ready
}
`;
