/**
 * Pipelines, steps, logs, variables, schedules, runners, caches and deployments.
 *
 * A run is stored as a plan and a start time; its state, log and deployments are worked out
 * from the clock on every request, so a run in progress really does progress.
 */
import type { Branch, CommitStatus } from '@/api/models';
import type {
  Annotation,
  Cache,
  Deployment,
  Environment,
  EnvironmentTier,
  KnownHost,
  Pipeline,
  Report,
  Runner,
  Schedule,
  State,
  Step,
  Target,
  TestCase,
  TestCaseReason,
  TestSummary,
  Variable,
} from '@/features/pipelines/types';
import { daysAgo, hoursAgo, minutesAgo } from './clock';
import type { MockDb, MockRepo } from './db';
import { created, fail, MockResponse, noContent, paginate, text, type MockRequest, type MockServer } from './server';

interface StepPlan {
  name: string;
  image: string;
  /** What the step prints; lines starting "+ " are its script commands. */
  output: string[];
  seconds: number;
  manual?: boolean;
  deployment?: string;
  fails?: boolean;
  tests?: { summary: TestSummary; cases: (TestCase & { reasons: TestCaseReason[] })[] };
}

interface RunStep {
  uuid: string;
  plan: StepPlan;
  manualStartedAt?: number;
}

interface Run {
  uuid: string;
  repo: string;
  buildNumber: number;
  creator: string;
  target: Target;
  trigger: string;
  steps: RunStep[];
  /** Null until someone first looks, so the demo's running pipeline is still running. */
  startedAt: number | null;
  stoppedAt?: number;
  hasVariables?: boolean;
  /** Set for a run Bitbucket could not start at all. */
  problem?: string;
}

interface RepoState {
  /** Absent when Pipelines was never turned on. */
  enabled?: boolean;
  runs: Run[];
  nextBuild: number;
  schedules: (Schedule & { executions: string[] })[];
  caches: Cache[];
  sshKey?: { public_key: string };
  knownHosts: KnownHost[];
  environments: Environment[];
}

const QUEUE_MS = 2000;
export const OUT_OF_MINUTES = 'Your workspace has exceeded its build minutes limit for this month.';
const ERROR_WORKSPACE = 'sam-rivera';

const esc = (code: number, value: string) => `\x1b[${code}m${value}\x1b[0m`;
const green = (v: string) => esc(32, v);
const red = (v: string) => esc(31, v);
const grey = (v: string) => esc(90, v);
const bold = (v: string) => esc(1, v);

// ---------------------------------------------------------------------------------------------
// What the steps do

const test = (seconds = 24): StepPlan => ({
  name: 'Test',
  image: 'oven/bun:1',
  seconds,
  output: [
    '+ bun install --frozen-lockfile',
    bold('bun install') + grey(' v1.4.5'),
    'Resolved, downloaded and extracted [412]',
    `${green('+')} react@19.3.0`,
    `${green('+')} vite@8.1.0`,
    `${green('+')} vitest@5.0.2`,
    '412 packages installed ' + grey('[3.21s]'),
    '+ bun run test',
    bold(' RUN ') + grey(' v5.0.2 /opt/atlassian/pipelines/agent/build'),
    ` ${green('✓')} src/lib/money.test.ts ${grey('(1 test) 4ms')}`,
    ` ${green('✓')} src/cart/cart.test.ts ${grey('(6 tests) 11ms')}`,
    ` ${green('✓')} src/checkout/address.test.ts ${grey('(9 tests) 23ms')}`,
    ` ${green('✓')} src/checkout/payment.test.ts ${grey('(14 tests) 187ms')}`,
    '',
    ` Test Files  ${green('4 passed')} (4)`,
    `      Tests  ${green('30 passed')} (30)`,
    grey('   Duration  1.84s'),
  ],
});

const failingTest: StepPlan = {
  ...test(31),
  fails: true,
  output: [
    ...test().output.slice(0, 11),
    ` ${red('✗')} src/cart/discounts.test.ts ${grey('(1 test | 1 failed) 9ms')}`,
    `   ${red('×')} fixed discounts apply before percentages`,
    '',
    esc(41, bold(' FAIL ')) + ' src/cart/discounts.test.ts > fixed discounts apply before percentages',
    red('AssertionError: expected 8000 to be 8100'),
    `${green('- Expected')}`,
    `${red('+ Received')}`,
    `${green('- 8100')}`,
    `${red('+ 8000')}`,
    grey(' ❯ src/cart/discounts.test.ts:9:18'),
    '',
    ` Test Files  ${red('1 failed')} | ${green('3 passed')} (4)`,
    `      Tests  ${red('1 failed')} | ${green('29 passed')} (30)`,
    red('error: script "test" exited with code 1'),
  ],
  tests: {
    summary: {
      number_of_test_cases: 30,
      number_of_successful_test_cases: 29,
      number_of_failed_test_cases: 1,
      number_of_error_test_cases: 0,
      number_of_skipped_test_cases: 0,
    },
    cases: [
      {
        uuid: '{7e57ca5e-0000-4000-8000-000000000001}',
        name: 'fixed discounts apply before percentages',
        fully_qualified_name: 'src/cart/discounts.test.ts.fixed discounts apply before percentages',
        status: 'FAILED',
        reasons: [
          {
            message: 'AssertionError: expected 8000 to be 8100',
            stack_trace: '    at src/cart/discounts.test.ts:9:18\n    at applyDiscounts (src/cart/discounts.ts:16:10)',
          },
        ],
      },
    ],
  },
};

const build = (seconds = 20): StepPlan => ({
  name: 'Build',
  image: 'oven/bun:1',
  seconds,
  output: [
    '+ bun run build',
    bold('vite') + grey(' v8.1.0 ') + green('building for production...'),
    'transforming...',
    `${green('✓')} 214 modules transformed.`,
    'rendering chunks...',
    'computing gzip size...',
    `${grey('dist/')}index.html                  ${bold('0.46 kB')}`,
    `${grey('dist/')}${esc(35, 'assets/index-b7c1.css')}     ${bold('8.12 kB')}`,
    `${grey('dist/')}${esc(36, 'assets/index-9f3a.js')}    ${bold('188.30 kB')}`,
    green('✓ built in 2.41s'),
  ],
});

const deploy = (environment: string, manual: boolean, seconds = 18): StepPlan => ({
  name: `Deploy to ${environment}`,
  image: 'amazon/aws-cli:2',
  seconds,
  manual,
  deployment: environment,
  output: [
    '+ ./scripts/deploy.sh',
    `Deploying to ${bold(environment)}`,
    'upload: dist/index.html to s3://northwind-store/index.html',
    'upload: dist/assets/index-b7c1.css to s3://northwind-store/assets/index-b7c1.css',
    'upload: dist/assets/index-9f3a.js to s3://northwind-store/assets/index-9f3a.js',
    'Invalidating CDN cache...',
    green(`✓ ${environment} is up to date`),
  ],
});

const audit: StepPlan = {
  name: 'Audit dependencies',
  image: 'oven/bun:1',
  seconds: 14,
  output: ['+ bun audit', `${green('No vulnerabilities found')} ${grey('(412 packages)')}`],
};

const goTest: StepPlan = {
  name: 'Test',
  image: 'golang:1.26',
  seconds: 38,
  output: [
    '+ go test ./...',
    'ok  \tnorthwind.example/payments/internal/charge\t0.412s',
    'ok  \tnorthwind.example/payments/internal/refund\t0.208s',
    green('PASS'),
  ],
};

const prCheck: StepPlan = {
  name: 'Check pull request',
  image: 'oven/bun:1',
  seconds: 22,
  output: ['+ bun run lint', green('✓ No lint errors'), '+ bun run test', ` Tests  ${green('30 passed')} (30)`],
};

/** The steps of a run started from the app, picked the way the demo pipelines file would. */
function planFor(repo: string, target: Target): StepPlan[] {
  const { selector } = target;
  if (selector?.type === 'custom') {
    if (selector.pattern === 'nightly-audit') return [audit];
    return [{ ...deploy('staging', false, 12), name: 'Deploy' }];
  }
  if (selector?.type === 'pull-requests') return [prCheck];
  if (repo.endsWith('/payments-api')) return [goTest];
  if (target.ref_name === 'main') return [test(18), build(15), deploy('staging', false, 14), deploy('production', true, 14)];
  return [test()];
}

// ---------------------------------------------------------------------------------------------
// Working out where a run has got to

interface StepView {
  step: Step;
  log: string | null;
}

const done = (result: string): State => ({ name: 'COMPLETED', result: { name: result } });
const iso = (ms: number) => new Date(ms).toISOString();

const setupLines = (run: Run) => [
  '+ umask 000',
  `+ git clone --branch="${run.target.ref_name ?? 'main'}" --depth 50 https://x-token-auth:$REPOSITORY_OAUTH_ACCESS_TOKEN@bitbucket.org/${run.repo}.git $BUILD_DIR`,
  "Cloning into '/opt/atlassian/pipelines/agent/build'...",
  `+ git reset --hard ${run.target.commit?.hash.slice(0, 12)}`,
  `HEAD is now at ${run.target.commit?.hash.slice(0, 7)}`,
  '',
];

const teardownLines = (plan: StepPlan) => [
  '',
  'Searching for test report files in directories named [test-results, test-reports]',
  plan.tests ? 'Finished scanning for test reports. Found 1 test report files.' : 'Finished scanning for test reports. Found 0 test report files.',
  'Cache "bun": Skipping upload for existing cache',
];

function stepLog(run: Run, plan: StepPlan, fraction: number, complete: boolean): string {
  const shown = complete ? plan.output : plan.output.slice(0, Math.ceil(plan.output.length * fraction));
  const lines = [...setupLines(run), ...shown, ...(complete ? teardownLines(plan) : [])];
  return `${lines.join('\n')}\n`;
}

function command(line: string) {
  return { name: line, command: line };
}

function stepView(run: Run, at: RunStep, state: State, times: { start?: number; end?: number; now: number }, log: string | null): StepView {
  const { plan } = at;
  const { start, end, now } = times;
  return {
    log,
    step: {
      type: 'pipeline_step',
      uuid: at.uuid,
      name: plan.name,
      state,
      trigger: { type: plan.manual ? 'pipeline_step_trigger_manual' : 'pipeline_step_trigger_automatic' },
      image: { name: plan.image },
      ...(start !== undefined ? { started_on: iso(start) } : {}),
      ...(end !== undefined ? { completed_on: iso(end) } : {}),
      duration_in_seconds: start === undefined ? 0 : Math.round(((end ?? now) - start) / 1000),
      build_seconds_used: start === undefined ? 0 : Math.round(((end ?? now) - start) / 1000),
      setup_commands: setupLines(run)
        .filter((l) => l.startsWith('+ '))
        .map((l) => command(l.slice(2))),
      script_commands: plan.output.filter((l) => l.startsWith('+ ')).map((l) => command(l.slice(2))),
      teardown_commands: [],
    },
  };
}

function snapshot(run: Run, db: MockDb, now = Date.now()) {
  run.startedAt ??= now;
  const views: StepView[] = [];
  let state: State | undefined;
  let completedAt: number | undefined;
  let cursor = run.startedAt + QUEUE_MS;
  let used = 0;

  for (const at of run.steps) {
    const { plan } = at;
    const idle = (stepState: State) => views.push(stepView(run, at, stepState, { now }, null));
    if (run.problem) {
      idle(done('NOT_RUN'));
      continue;
    }
    if (state) {
      // Something earlier is unfinished, so this one is still to come; if the run is over, it never will.
      idle(state.name === 'COMPLETED' ? done('NOT_RUN') : { name: 'PENDING' });
      continue;
    }
    if (plan.manual && at.manualStartedAt === undefined) {
      if (run.stoppedAt !== undefined) {
        state = done('STOPPED');
        completedAt = run.stoppedAt;
        idle(done('NOT_RUN'));
      } else {
        state = { name: 'IN_PROGRESS', stage: { name: 'PAUSED' } };
        idle({ name: 'PENDING', stage: { name: 'PAUSED' } });
      }
      continue;
    }
    const start = Math.max(cursor, at.manualStartedAt ?? cursor);
    const end = start + plan.seconds * 1000;
    if (run.stoppedAt !== undefined && run.stoppedAt < end) {
      state = done('STOPPED');
      completedAt = run.stoppedAt;
      if (run.stoppedAt > start) {
        const log = stepLog(run, plan, (run.stoppedAt - start) / (end - start), false);
        views.push(stepView(run, at, done('STOPPED'), { start, end: run.stoppedAt, now }, log));
        used += (run.stoppedAt - start) / 1000;
      } else idle(done('NOT_RUN'));
    } else if (now < start) {
      state = { name: 'IN_PROGRESS', stage: { name: 'RUNNING' } };
      idle({ name: 'PENDING' });
    } else if (now < end) {
      state = { name: 'IN_PROGRESS', stage: { name: 'RUNNING' } };
      views.push(stepView(run, at, { name: 'IN_PROGRESS' }, { start, now }, stepLog(run, plan, (now - start) / (end - start), false)));
      used += (now - start) / 1000;
    } else {
      views.push(stepView(run, at, done(plan.fails ? 'FAILED' : 'SUCCESSFUL'), { start, end, now }, stepLog(run, plan, 1, true)));
      used += plan.seconds;
      cursor = end;
      if (plan.fails) {
        state = done('FAILED');
        completedAt = end;
      }
    }
  }

  if (run.problem) {
    state = { name: 'COMPLETED', result: { name: 'ERROR', error: { message: run.problem } } };
    completedAt = run.startedAt;
  } else if (!state) {
    state = done('SUCCESSFUL');
    completedAt = cursor;
  }

  const pipeline: Pipeline = {
    type: 'pipeline',
    uuid: run.uuid,
    build_number: run.buildNumber,
    creator: db.account(run.creator),
    target: run.target,
    trigger: { name: run.trigger, type: `pipeline_trigger_${run.trigger.toLowerCase()}` },
    state,
    created_on: iso(run.startedAt),
    ...(completedAt !== undefined ? { completed_on: iso(completedAt) } : {}),
    build_seconds_used: Math.round(used),
    // Waiting on a person doesn't count towards how long a run has taken.
    duration_in_seconds: Math.round(state.stage?.name === 'PAUSED' ? used : ((completedAt ?? now) - run.startedAt) / 1000),
    has_variables: !!run.hasVariables,
    links: { html: { href: `https://bitbucket.org/${run.repo}/pipelines/results/${run.buildNumber}` } },
  };
  return { pipeline, views };
}

// ---------------------------------------------------------------------------------------------
// Seed

const STATUS_FILTERS: Record<string, (s: State) => boolean> = {
  PASSED: (s) => s.result?.name === 'SUCCESSFUL',
  FAILED: (s) => s.result?.name === 'FAILED' || s.result?.name === 'ERROR',
  STOPPED: (s) => s.result?.name === 'STOPPED',
  PAUSED: (s) => s.stage?.name === 'PAUSED',
  BUILDING: (s) => s.name === 'IN_PROGRESS' && s.stage?.name === 'RUNNING',
  PENDING: (s) => s.name === 'PENDING',
};

export function registerPipelines(server: MockServer, db: MockDb) {
  const repos = new Map<string, RepoState>();
  const variables = new Map<string, Variable[]>();
  const runners = new Map<string, Runner[]>();

  const stateOf = (name: string): RepoState => {
    let state = repos.get(name);
    if (!state) {
      state = { runs: [], nextBuild: 1, schedules: [], caches: [], knownHosts: [], environments: [] };
      repos.set(name, state);
    }
    return state;
  };
  const repoOf = (request: MockRequest) => {
    const repo = db.repo(request.params);
    return { repo, name: repo.data.full_name, state: stateOf(repo.data.full_name) };
  };

  const addRun = (
    name: string,
    run: Omit<Run, 'uuid' | 'repo' | 'buildNumber' | 'steps' | 'target'> & {
      ref: string;
      plan: StepPlan[];
      selector?: Target['selector'];
      /** What was asked for, when that is more than a branch. */
      target?: Target;
    },
  ) => {
    const state = stateOf(name);
    const { ref, plan, selector, target, ...rest } = run;
    const commit = db.commitAt(db.repos.get(name)!, ref);
    const full: Run = {
      ...rest,
      uuid: db.uuid(),
      repo: name,
      buildNumber: state.nextBuild++,
      target: {
        type: 'pipeline_ref_target',
        ref_type: 'branch',
        ref_name: ref,
        selector: selector ?? { type: 'default' },
        ...target,
        commit: { type: 'commit', hash: commit.hash },
      },
      steps: plan.map((p) => ({ uuid: db.uuid(), plan: p })),
    };
    state.runs.push(full);
    reportStatus(full);
    return full;
  };
  /** Every run is also a build status on its commit, which is what pull requests show. */
  const reportStatus = (run: Run) => {
    const { commit, ref_name, selector } = run.target;
    const now = () => snapshot(run, db).pipeline;
    const status: CommitStatus = {
      type: 'build',
      key: `pipeline-${selector?.pattern ?? 'default'}`,
      name: `Pipeline #${run.buildNumber} for ${ref_name ?? commit!.hash.slice(0, 7)}`,
      url: `https://bitbucket.org/${run.repo}/addon/pipelines/home#!/results/${run.buildNumber}`,
      refname: ref_name,
      get state() {
        const { name, result, stage } = now().state;
        // Waiting for someone to start a manual step counts as done.
        if (name !== 'COMPLETED') return stage?.name === 'PAUSED' ? 'SUCCESSFUL' : 'INPROGRESS';
        return result?.name === 'SUCCESSFUL' ? 'SUCCESSFUL' : result?.name === 'STOPPED' ? 'STOPPED' : 'FAILED';
      },
      get created_on() {
        return now().created_on;
      },
      get updated_on() {
        return now().completed_on ?? now().created_on;
      },
    };
    // A later run of the same definition replaces the earlier one's status.
    const others = db.statuses.get(commit!.hash)?.filter((s) => s.key !== status.key) ?? [];
    db.statuses.set(commit!.hash, [...others, status]);
  };
  const ago = (isoDate: string) => Date.parse(isoDate);
  /** Releases a run's manual steps, as if someone tapped Start as soon as they could. */
  const released = (run: Run) => {
    for (const step of run.steps) if (step.plan.manual) step.manualStartedAt = run.startedAt!;
  };

  const main = { selector: { type: 'branches' as const, pattern: 'main' } };
  const mainPlan = () => [test(18), build(20), deploy('staging', false), deploy('production', true)];

  // storefront-web: one of everything, oldest first so build numbers rise with time.
  const web = 'northwind/storefront-web';
  const webState = stateOf(web);
  webState.enabled = true;
  webState.nextBuild = 38;
  webState.environments = (['Test', 'Staging', 'Production'] as const).map((tier, rank) => environment(tier, tier, rank, tier === 'Production'));
  released(
    addRun(web, {
      ref: 'v1.0.0',
      target: { type: 'pipeline_ref_target', ref_type: 'tag', ref_name: 'v1.0.0' },
      creator: 'priya',
      trigger: 'PUSH',
      startedAt: ago(daysAgo(29)),
      plan: mainPlan(),
    }),
  );
  released(addRun(web, { ref: 'main', creator: 'mei', trigger: 'PUSH', startedAt: ago(daysAgo(2)), plan: mainPlan(), ...main }));
  addRun(web, {
    ref: 'main',
    creator: 'devbot',
    trigger: 'SCHEDULE',
    startedAt: ago(hoursAgo(31)),
    plan: [audit],
    selector: { type: 'custom', pattern: 'nightly-audit' },
  });
  const stopped = addRun(web, { ref: 'fix/currency-rounding', creator: 'sam', trigger: 'PUSH', startedAt: ago(hoursAgo(9)), plan: [test(40)] });
  stopped.stoppedAt = stopped.startedAt! + 21_000;
  addRun(web, { ref: 'fix/currency-rounding', creator: 'sam', trigger: 'MANUAL', startedAt: ago(hoursAgo(8)), plan: [test()] });
  addRun(web, { ref: 'main', creator: 'jonas', trigger: 'MANUAL', startedAt: ago(hoursAgo(7)), plan: mainPlan(), ...main });
  const failed = addRun(web, { ref: 'feature/cart-discounts', creator: 'priya', trigger: 'PUSH', startedAt: ago(hoursAgo(5)), plan: [failingTest] });
  addRun(web, { ref: 'feature/gift-cards', creator: 'mei', trigger: 'PUSH', startedAt: null, plan: [test(45)] });
  addRun(web, { ref: 'main', creator: 'sam', trigger: 'PUSH', startedAt: null, plan: mainPlan(), ...main });

  const api = 'northwind/payments-api';
  const apiState = stateOf(api);
  apiState.enabled = true;
  apiState.environments = [environment('Production', 'Production', 2, false)];
  addRun(api, { ref: 'main', creator: 'mei', trigger: 'PUSH', startedAt: ago(daysAgo(12)), plan: [goTest] });
  addRun(api, { ref: 'feature/idempotency-keys', creator: 'jonas', trigger: 'PUSH', startedAt: ago(hoursAgo(4)), plan: [goTest] });

  // infrastructure never had Pipelines turned on. dotfiles ran out of build minutes.
  const dotfiles = 'sam-rivera/dotfiles';
  stateOf(dotfiles).enabled = true;
  addRun(dotfiles, { ref: 'main', creator: 'sam', trigger: 'PUSH', startedAt: ago(daysAgo(15)), problem: OUT_OF_MINUTES, plan: [goTest] });

  variables.set(web, [
    variable('API_URL', 'https://api.staging.northwind.example', false),
    variable('NPM_TOKEN', 'npm_demo', true),
  ]);
  variables.set('workspace:northwind', [variable('SLACK_CHANNEL', '#releases', false), variable('SONAR_TOKEN', 'demo', true)]);
  variables.set(`${web}:${webState.environments[2].uuid}`, [
    variable('BUCKET', 'northwind-store', false),
    variable('DEPLOY_ROLE', 'arn:aws:iam::000000000000:role/deploy', true),
  ]);

  runners.set(web, [runner('office-mac-mini', ['self.hosted', 'macos'], 'ONLINE')]);
  runners.set('workspace:northwind', [
    runner('build-box', ['self.hosted', 'linux'], 'ONLINE'),
    runner('old-laptop', ['self.hosted', 'linux'], 'OFFLINE'),
  ]);

  webState.schedules = [
    {
      uuid: db.uuid(),
      enabled: true,
      cron_pattern: '0 0 2 * * ? *',
      target: { type: 'pipeline_ref_target', ref_type: 'branch', ref_name: 'main', selector: { type: 'custom', pattern: 'nightly-audit' } },
      executions: [webState.runs[2].uuid],
    },
    {
      uuid: db.uuid(),
      enabled: false,
      cron_pattern: '0 30 8 ? * MON *',
      target: { type: 'pipeline_ref_target', ref_type: 'branch', ref_name: 'main', selector: { type: 'branches', pattern: 'main' } },
      executions: [],
    },
  ];
  webState.caches = [
    { uuid: db.uuid(), name: 'bun', path: '~/.bun/install/cache', file_size_bytes: 48_300_000, created_on: hoursAgo(5) },
    { uuid: db.uuid(), name: 'node', path: 'node_modules', file_size_bytes: 187_900_000, created_on: daysAgo(2) },
  ];
  webState.sshKey = { public_key: 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIPipelinesDemoKeyOnlyNotARealKey000000000 pipelines@northwind' };
  webState.knownHosts = [
    {
      uuid: db.uuid(),
      hostname: 'deploy.northwind.example',
      public_key: { key_type: 'ssh-ed25519', sha256_fingerprint: 'SHA256:2m0v1dYvQk6nq0d3q8m0ZyWb1cJtq8kqkq1m0demoKey' },
    },
  ];

  function environment(name: string, tier: EnvironmentTier, rank: number, adminOnly: boolean): Environment {
    return {
      uuid: db.uuid(),
      name,
      slug: name.toLowerCase(),
      rank,
      environment_type: { name: tier, rank: TIER_RANK[tier] },
      lock: { name: 'OPEN' },
      restrictions: { admin_only: adminOnly },
      hidden: false,
    };
  }
  function variable(key: string, value: string, secured: boolean): Variable {
    return { uuid: db.uuid(), key, value, secured };
  }
  function runner(name: string, labels: string[], status: string): Runner {
    return {
      uuid: db.uuid(),
      name,
      labels,
      state: { status, updated_on: minutesAgo(3), cordoned: false },
      created_on: daysAgo(80),
      oauth_client: { id: `demo-client-${name}` },
    };
  }

  // -------------------------------------------------------------------------------------------
  // Pipelines

  /** As on Bitbucket, a build number finds a run and its steps, but nothing further down. */
  const findRun = (request: MockRequest, byNumber = false) => {
    const { state } = repoOf(request);
    const id = request.params.pipeline_uuid;
    const run = state.runs.find((r) => r.uuid === id || (byNumber && String(r.buildNumber) === id));
    if (!run) throw fail(404, 'No pipeline with that UUID.');
    return run;
  };
  const findStep = (request: MockRequest) => {
    const run = findRun(request);
    const view = snapshot(run, db).views.find((v) => v.step.uuid === request.params.step_uuid);
    if (!view) throw fail(404, 'No step with that UUID.');
    return { run, view, step: run.steps.find((s) => s.uuid === request.params.step_uuid)! };
  };

  const PIPELINES = '/repositories/{workspace}/{repo_slug}/pipelines';
  const PIPELINE = `${PIPELINES}/{pipeline_uuid}`;
  const STEP = `${PIPELINE}/steps/{step_uuid}`;

  server.on('GET', PIPELINES, (request) => {
    const { state } = repoOf(request);
    const statuses = request.queryAll('status');
    const branch = request.query['target.branch'];
    const items = state.runs
      .map((run) => snapshot(run, db).pipeline)
      .filter((p) => !statuses.length || statuses.some((s) => STATUS_FILTERS[s]?.(p.state)))
      .filter((p) => !branch || p.target.ref_name === branch);
    return paginate(items, request, { sort: '-created_on' });
  });

  server.on('POST', PIPELINES, (request) => {
    const { repo, name, state } = repoOf(request);
    if (!state.enabled) return serviceError(404, 'Not found', 'account-service.repository.not-found', 'Repository does not exist.');
    if (name.startsWith(`${ERROR_WORKSPACE}/`)) return fail(400, OUT_OF_MINUTES);
    const { target, variables: given } = request.body as { target: Target; variables?: unknown[] };
    const ref = target.ref_name ?? target.source ?? target.commit?.hash;
    if (!ref) return fail(400, 'A target needs a ref or a commit.');
    const commit = db.commitAt(repo, target.commit?.hash ?? ref);
    const run = addRun(name, {
      ref: commit.hash,
      target,
      creator: db.me,
      trigger: 'MANUAL',
      startedAt: Date.now(),
      plan: planFor(name, target),
      hasVariables: !!given?.length,
    });
    return created(snapshot(run, db).pipeline);
  });

  server.on('GET', PIPELINE, (request) => snapshot(findRun(request, true), db).pipeline);
  server.on('POST', `${PIPELINE}/stopPipeline`, (request) => {
    const run = findRun(request);
    if (snapshot(run, db).pipeline.state.name === 'COMPLETED') return fail(400, 'The pipeline has already finished.');
    run.stoppedAt = Date.now();
    return noContent();
  });
  server.on('GET', `${PIPELINE}/steps`, (request) =>
    paginate(
      snapshot(findRun(request, true), db).views.map((v) => v.step),
      request,
      { pagelen: 100 },
    ),
  );
  server.on('GET', STEP, (request) => findStep(request).view.step);
  server.on('POST', `${STEP}/start`, (request) => {
    const { view, step } = findStep(request);
    if (view.step.state.stage?.name !== 'PAUSED') return fail(400, 'This step is not waiting to be started.');
    step.manualStartedAt = Date.now();
    return noContent();
  });

  server.on('GET', `${STEP}/log`, (request) => {
    const { view } = findStep(request);
    if (view.log === null) return fail(404, 'No log exists for this step.');
    const range = /^bytes=(\d+)-/.exec(request.headers.range ?? '');
    if (!range) return text(view.log, 'application/octet-stream');
    const from = Number(range[1]);
    // Ranges count bytes, not characters.
    let bytes = 0;
    let index = 0;
    while (index < view.log.length && bytes < from) {
      const char = String.fromCodePoint(view.log.codePointAt(index)!);
      bytes += utf8Bytes(char);
      index += char.length;
    }
    if (index >= view.log.length) return fail(416, 'Requested range not satisfiable.');
    const rest = view.log.slice(index);
    const total = bytes + utf8Bytes(rest);
    return new MockResponse(206, rest, {
      'content-type': 'application/octet-stream',
      'content-range': `bytes ${bytes}-${total - 1}/${total}`,
    });
  });

  const testsOf = (request: MockRequest) => {
    const { view, step } = findStep(request);
    if (!step.plan.tests || view.step.state.name !== 'COMPLETED') {
      throw serviceError(404, 'Not found', 'report-service.test-report.not-found', 'No test report exists for the step.');
    }
    return step.plan.tests;
  };
  server.on('GET', `${STEP}/test_reports`, (request) => testsOf(request).summary);
  server.on('GET', `${STEP}/test_reports/test_cases`, (request) =>
    paginate(
      testsOf(request).cases.map(({ reasons: _, ...testCase }) => testCase),
      request,
    ),
  );
  server.on('GET', `${STEP}/test_reports/test_cases/{test_case_uuid}/test_case_reasons`, (request) => {
    const found = testsOf(request).cases.find((c) => c.uuid === request.params.test_case_uuid);
    if (!found) return fail(404, 'No such test case.');
    return paginate(found.reasons, request);
  });

  // -------------------------------------------------------------------------------------------
  // Settings

  const CONFIG = '/repositories/{workspace}/{repo_slug}/pipelines_config';
  server.on('GET', CONFIG, (request) => {
    const { state } = repoOf(request);
    if (state.enabled === undefined) return fail(404, 'Not found');
    return { type: 'repository_pipelines_configuration', enabled: state.enabled };
  });
  server.on('PUT', CONFIG, (request) => {
    const { state } = repoOf(request);
    state.enabled = !!request.body.enabled;
    return { type: 'repository_pipelines_configuration', enabled: state.enabled };
  });

  const registerVariables = (template: string, scope: (request: MockRequest) => string, { readOne = true } = {}) => {
    const list = (request: MockRequest) => {
      const key = scope(request);
      if (!variables.has(key)) variables.set(key, []);
      return variables.get(key)!;
    };
    // Secured values are write-only.
    const shown = ({ value, ...v }: Variable) => (v.secured ? v : { ...v, value });
    const find = (request: MockRequest) => {
      const found = list(request).find((v) => v.uuid === request.params.variable_uuid);
      if (!found) throw fail(404, 'No such variable.');
      return found;
    };
    const check = (request: MockRequest, own?: Variable) => {
      const { key } = request.body;
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key ?? '')) {
        return serviceError(400, 'Bad request', 'variable-service.request.validation-error', 'The request body contains invalid properties', {
          'key-invalid': 'Variable key should contain only alphanumeric characters and underscores and should not begin with a number.',
        });
      }
      if (list(request).some((v) => v !== own && v.key === key)) {
        const where = request.params.repo_slug ? ` for repository ${db.repo(request.params).data.uuid}` : '';
        return serviceError(409, 'Conflict', 'variable-service.variable.duplicate', `A variable with the key provided already exists${where}.`);
      }
      return null;
    };
    server.on('GET', template, (request) => paginate(list(request).map(shown), request));
    server.on('POST', template, (request) => {
      const problem = check(request);
      if (problem) return problem;
      const { key, value = '', secured = false } = request.body;
      const added = variable(key, value, secured);
      list(request).push(added);
      return created(shown(added));
    });
    // Environment variables can't be read one at a time.
    if (readOne) server.on('GET', `${template}/{variable_uuid}`, (request) => shown(find(request)));
    server.on('PUT', `${template}/{variable_uuid}`, (request) => {
      const found = find(request);
      const next = { key: request.body.key ?? found.key };
      const problem = check({ ...request, body: next }, found);
      if (problem) return problem;
      Object.assign(found, next, { value: request.body.value ?? found.value, secured: request.body.secured ?? found.secured });
      return shown(found);
    });
    server.on('DELETE', `${template}/{variable_uuid}`, (request) => {
      list(request).splice(list(request).indexOf(find(request)), 1);
      return noContent();
    });
  };
  registerVariables(`${CONFIG}/variables`, (r) => repoOf(r).name);
  registerVariables('/workspaces/{workspace}/pipelines-config/variables', (r) => `workspace:${db.workspace(r.params.workspace).slug}`);
  registerVariables(
    '/repositories/{workspace}/{repo_slug}/deployments_config/environments/{environment_uuid}/variables',
    (r) => `${repoOf(r).name}:${r.params.environment_uuid}`,
    { readOne: false },
  );

  const registerRunners = (template: string, scope: (request: MockRequest) => string) => {
    const list = (request: MockRequest) => {
      const key = scope(request);
      if (!runners.has(key)) runners.set(key, []);
      return runners.get(key)!;
    };
    const find = (request: MockRequest) => {
      const found = list(request).find((r) => r.uuid === request.params.runner_uuid);
      if (!found) throw fail(404, 'No such runner.');
      return found;
    };
    server.on('GET', template, (request) => paginate(list(request), request));
    server.on('POST', template, (request) => {
      const added = runner(request.body.name, request.body.labels ?? [], 'UNREGISTERED');
      list(request).push(added);
      // The secret is in this response and never again.
      return { ...added, oauth_client: { ...added.oauth_client, secret: 'demo-secret-shown-once' } };
    });
    server.on('GET', `${template}/{runner_uuid}`, find);
    server.on('PUT', `${template}/{runner_uuid}`, (request) => {
      const found = find(request);
      const { name, labels, state } = request.body;
      if (!name) return fail(400, 'Cannot build the runner: some required attributes are not set [name]');
      Object.assign(found, { name, labels: labels ?? found.labels });
      if (state?.status) found.state = { ...found.state, status: state.status };
      return found;
    });
    server.on('DELETE', `${template}/{runner_uuid}`, (request) => {
      list(request).splice(list(request).indexOf(find(request)), 1);
      return noContent();
    });
  };
  registerRunners('/repositories/{workspace}/{repo_slug}/pipelines-config/runners', (r) => repoOf(r).name);
  registerRunners('/workspaces/{workspace}/pipelines-config/runners', (r) => `workspace:${db.workspace(r.params.workspace).slug}`);

  const SCHEDULES = `${CONFIG}/schedules`;
  const findSchedule = (request: MockRequest) => {
    const found = repoOf(request).state.schedules.find((s) => s.uuid === request.params.schedule_uuid);
    if (!found) throw fail(404, 'No such schedule.');
    return found;
  };
  const scheduleData = ({ executions: _, ...schedule }: RepoState['schedules'][number]) => schedule;
  server.on('GET', SCHEDULES, (request) => paginate(repoOf(request).state.schedules.map(scheduleData), request));
  server.on('POST', SCHEDULES, (request) => {
    const { cron_pattern: cron, target, enabled = true } = request.body;
    if (String(cron).trim().split(/\s+/).length < 6) {
      return serviceError(400, 'Bad request', 'result-service.schedule.schedule-creation-failed', 'expression is not a valid QUARTZ CRON expression');
    }
    const schedule = { uuid: db.uuid(), enabled, cron_pattern: cron, target, created_on: new Date().toISOString(), executions: [] };
    repoOf(request).state.schedules.push(schedule);
    return created(scheduleData(schedule));
  });
  server.on('GET', `${SCHEDULES}/{schedule_uuid}`, (request) => scheduleData(findSchedule(request)));
  server.on('PUT', `${SCHEDULES}/{schedule_uuid}`, (request) => {
    const schedule = findSchedule(request);
    schedule.enabled = !!request.body.enabled;
    return scheduleData(schedule);
  });
  server.on('DELETE', `${SCHEDULES}/{schedule_uuid}`, (request) => {
    const { schedules } = repoOf(request).state;
    schedules.splice(schedules.indexOf(findSchedule(request)), 1);
    return noContent();
  });
  server.on('GET', `${SCHEDULES}/{schedule_uuid}/executions`, (request) => {
    const { state } = repoOf(request);
    const executions = findSchedule(request).executions.flatMap((uuid) => {
      const run = state.runs.find((r) => r.uuid === uuid);
      if (!run) return [];
      const { pipeline } = snapshot(run, db);
      return { type: 'pipeline_schedule_execution_executed', created_on: pipeline.created_on, pipeline };
    });
    return paginate(executions, request);
  });

  const SSH = `${CONFIG}/ssh`;
  server.on('GET', `${SSH}/key_pair`, (request) => repoOf(request).state.sshKey ?? fail(404, 'SSH key pair does not exist.'));
  server.on('PUT', `${SSH}/key_pair`, (request) => {
    const { state } = repoOf(request);
    state.sshKey = { public_key: request.body.public_key };
    return state.sshKey;
  });
  server.on('DELETE', `${SSH}/key_pair`, (request) => {
    delete repoOf(request).state.sshKey;
    return noContent();
  });
  server.on('GET', `${SSH}/known_hosts`, (request) => paginate(repoOf(request).state.knownHosts, request));
  server.on('POST', `${SSH}/known_hosts`, (request) => {
    const { hostname, public_key } = request.body;
    if (['github.com', 'bitbucket.org'].includes(hostname)) {
      return serviceError(400, 'Bad request', 'variable-service.request.validation-error', 'The request body contains invalid properties', {
        'hostname-not-allowed': 'SSH for this hostname is already configured by Bitbucket',
      });
    }
    const host: KnownHost = {
      uuid: db.uuid(),
      hostname,
      public_key: { ...public_key, sha256_fingerprint: 'SHA256:demo0FingerprintFor0Added0Host0000000000000' },
    };
    repoOf(request).state.knownHosts.push(host);
    return created(host);
  });
  server.on('DELETE', `${SSH}/known_hosts/{known_host_uuid}`, (request) => {
    const { knownHosts } = repoOf(request).state;
    const at = knownHosts.findIndex((h) => h.uuid === request.params.known_host_uuid);
    if (at === -1) return fail(404, 'No such known host.');
    knownHosts.splice(at, 1);
    return noContent();
  });

  const CACHES = '/repositories/{workspace}/{repo_slug}/pipelines-config/caches';
  server.on('GET', CACHES, (request) => paginate(repoOf(request).state.caches, request));
  server.on('DELETE', CACHES, (request) => {
    const { state } = repoOf(request);
    if (!request.query.name) return fail(400, 'A cache name is required.');
    state.caches = state.caches.filter((c) => c.name !== request.query.name);
    return noContent();
  });
  server.on('DELETE', `${CACHES}/{cache_uuid}`, (request) => {
    const { state } = repoOf(request);
    if (!state.caches.some((c) => c.uuid === request.params.cache_uuid)) return fail(404, 'No such cache.');
    state.caches = state.caches.filter((c) => c.uuid !== request.params.cache_uuid);
    return noContent();
  });

  // -------------------------------------------------------------------------------------------
  // Deployments: every deploy step that started is one.

  const deployments = (name: string): Deployment[] => {
    const state = stateOf(name);
    return state.runs.flatMap((run) => {
      const { views } = snapshot(run, db);
      return run.steps.flatMap((at, i) => {
        const env = state.environments.find((e) => e.slug === at.plan.deployment);
        const { step } = views[i];
        if (!env || !step.started_on) return [];
        const running = step.state.name !== 'COMPLETED';
        const hash = run.target.commit!.hash;
        return {
          uuid: at.uuid.replace(/^\{0/, '{d'),
          environment: { uuid: env.uuid },
          state: {
            name: running ? 'IN_PROGRESS' : 'COMPLETED',
            ...(running ? {} : { status: { name: step.state.result!.name }, completed_on: step.completed_on! }),
            started_on: step.started_on,
          },
          release: { name: `#${run.buildNumber}`, commit: { hash }, created_on: step.started_on },
          deployable: { pipeline: { uuid: run.uuid }, commit: { hash } },
        };
      });
    });
  };

  const ENVIRONMENTS = '/repositories/{workspace}/{repo_slug}/environments';
  const findEnvironment = (request: MockRequest) => {
    const found = repoOf(request).state.environments.find((e) => e.uuid === request.params.environment_uuid);
    if (!found) throw fail(404, 'No such environment.');
    return found;
  };
  /** Deleted environments. Like Bitbucket, the next list still has them, under another name. */
  const deleted = new Set<object>();
  server.on('GET', ENVIRONMENTS, (request) => {
    const { state } = repoOf(request);
    const page = paginate([...state.environments], request, { pagelen: 100 });
    state.environments = state.environments.filter((e) => !deleted.has(e));
    return page;
  });
  server.on('GET', `${ENVIRONMENTS}/{environment_uuid}`, findEnvironment);
  server.on('POST', ENVIRONMENTS, (request) => {
    const { state } = repoOf(request);
    const { name, environment_type: type } = request.body;
    const slug = String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const invalid = !type?.name
      ? { 'environment.environment_type': 'Property environment_type is required' }
      : !/^[a-zA-Z0-9 \-_]+$/.test(name)
        ? { 'environment.name': 'Illegal characters in environment name. Environment names must conform to regex ^[a-zA-Z0-9 \\-_]+$' }
        : state.environments.some((e) => e.slug === slug)
          ? { 'environment.slug.unique': 'The slug generated from the name of the environment is not unique.' }
          : null;
    if (invalid) {
      // The deployments service sends no `error` wrapper.
      return new MockResponse(
        400,
        JSON.stringify({ key: 'deploy-service.request.validation-error', message: 'The request body contains invalid properties', arguments: invalid }),
      );
    }
    const added = { ...environment(name, type.name, state.environments.length, false), slug };
    state.environments.push(added);
    return created(added);
  });
  server.on('DELETE', `${ENVIRONMENTS}/{environment_uuid}`, (request) => {
    const environment = findEnvironment(request);
    environment.name += '_20261222_033447_241';
    deleted.add(environment);
    return noContent();
  });
  server.on('GET', '/repositories/{workspace}/{repo_slug}/deployments', (request) => {
    const { name } = repoOf(request);
    const wanted = request.query.environment;
    const items = deployments(name).filter((d) => !wanted || d.environment!.uuid === wanted);
    return paginate(items, request, { sort: '-state.started_on' });
  });

  // -------------------------------------------------------------------------------------------
  // Code Insights reports

  const reports = new Map<string, (Report & { annotations: Annotation[] })[]>([
    [
      `${web}@${failed.target.commit!.hash}`,
      [
        {
          uuid: db.uuid(),
          external_id: 'unit-tests',
          title: 'Unit tests',
          details: 'One discount rule no longer matches its test.',
          reporter: 'vitest',
          report_type: 'TEST',
          result: 'FAILED',
          data: [
            { title: 'Passed', type: 'NUMBER', value: 29 },
            { title: 'Failed', type: 'NUMBER', value: 1 },
            { title: 'Coverage', type: 'PERCENTAGE', value: 87.4 },
            { title: 'Time', type: 'DURATION', value: 2000 },
          ],
          annotations: [
            {
              uuid: db.uuid(),
              annotation_type: 'BUG',
              path: 'src/cart/discounts.ts',
              line: 16,
              summary: 'Percentage discounts are applied before fixed ones',
              details: 'Expected 8100, received 8000.',
              severity: 'HIGH',
            },
            {
              uuid: db.uuid(),
              annotation_type: 'CODE_SMELL',
              path: 'src/cart/discounts.ts',
              line: 14,
              summary: 'Loop can be simplified',
              severity: 'LOW',
            },
          ],
        },
      ],
    ],
  ]);
  const reportsFor = (request: MockRequest) => {
    const { repo, name } = repoOf(request);
    return reports.get(`${name}@${db.commitAt(repo, request.params.commit).hash}`) ?? [];
  };
  const findReport = (request: MockRequest) => {
    const found = reportsFor(request).find((r) => r.external_id === request.params.reportId || r.uuid === request.params.reportId);
    if (!found) throw fail(404, 'No such report.');
    return found;
  };
  const reportData = ({ annotations: _, ...report }: Report & { annotations: Annotation[] }) => report;
  const REPORTS = '/repositories/{workspace}/{repo_slug}/commit/{commit}/reports';
  server.on('GET', REPORTS, (request) => paginate(reportsFor(request).map(reportData), request));
  server.on('GET', `${REPORTS}/{reportId}`, (request) => reportData(findReport(request)));
  server.on('GET', `${REPORTS}/{reportId}/annotations`, (request) => paginate(findReport(request).annotations, request));

  registerFallbacks(server, db);
}

/**
 * The run screen reads refs, commits and files. Those routes belong to Repositories and Pull
 * requests; these only answer until theirs exist, because the first registration wins.
 */
function registerFallbacks(server: MockServer, db: MockDb) {
  const REPO = '/repositories/{workspace}/{repo_slug}';
  const branches = (repo: MockRepo): Branch[] => [...repo.git.branches.keys()].map((name) => db.toBranch(repo, name));
  const tags = (repo: MockRepo) =>
    [...repo.git.tags].map(([name, tag]) => ({ type: 'tag', name, target: db.toCommit(repo, db.commitAt(repo, tag.hash)) }));

  server.on('GET', `${REPO}/refs/branches`, (request) => paginate(branches(db.repo(request.params)), request));
  server.on('GET', `${REPO}/refs/branches/{name}`, (request) => {
    const repo = db.repo(request.params);
    return branches(repo).find((b) => b.name === request.params.name) ?? fail(404, `No branch ${request.params.name}`);
  });
  server.on('GET', `${REPO}/refs/tags`, (request) => paginate(tags(db.repo(request.params)), request));
  server.on('GET', `${REPO}/refs/tags/{name}`, (request) => {
    return tags(db.repo(request.params)).find((t) => t.name === request.params.name) ?? fail(404, `No tag ${request.params.name}`);
  });
  server.on('GET', `${REPO}/commit/{commit}`, (request) => {
    const repo = db.repo(request.params);
    return db.toCommit(repo, db.commitAt(repo, request.params.commit));
  });
  server.on('GET', `${REPO}/src/{commit}/{path}`, (request) => {
    const repo = db.repo(request.params);
    const file = db.commitAt(repo, request.params.commit).tree[request.params.path];
    return file === undefined ? fail(404, 'No such file.') : text(file);
  });
  server.on('GET', `${REPO}/pullrequests`, (request) => paginate([], request));
}

const TIER_RANK: Record<EnvironmentTier, number> = { Test: 0, Staging: 1, Production: 2 };

function utf8Bytes(value: string): number {
  let bytes = 0;
  for (const char of value) {
    const code = char.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** The shape the Pipelines services use: a bare status name, with the reason beside it. */
function serviceError(status: number, message: string, key: string, detail: string, args: Record<string, string> = {}) {
  return new MockResponse(status, JSON.stringify({ error: { message, detail, data: { key, arguments: args } } }));
}
