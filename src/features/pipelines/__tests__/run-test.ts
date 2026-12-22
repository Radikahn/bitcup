import { describeCron, buildCron } from '../settings/cron';
import { choicesFor, matchesGlob, parseDefinitions } from '../run/definitions';
import { runRequest } from '../run/request';

const YML = `
definitions:
  steps:
    - step: &test
        name: Test
        script: [bun test]
pipelines:
  default:
    - step: *test
  branches:
    'release/*':
      - step: *test
  pull-requests:
    '**':
      - step: *test
  tags:
    'v*':
      - step: *test
  custom:
    deploy:
      - variables:
          - name: TARGET
            default: staging
            allowed-values: [staging, production]
          - name: RETRIES
            default: 3
          - name: API_TOKEN
      - step: *test
`;

test('definitions and their variables are read, anchors and all', () => {
  const definitions = parseDefinitions(YML);
  expect(definitions.map((d) => `${d.type}:${d.pattern}`)).toEqual(['default:', 'branches:release/*', 'tags:v*', 'custom:deploy', 'pull-requests:**']);
  expect(definitions[3].variables).toEqual([
    { name: 'TARGET', default: 'staging', allowed: ['staging', 'production'], description: undefined },
    { name: 'RETRIES', default: '3', allowed: undefined, description: undefined },
    { name: 'API_TOKEN', default: undefined, allowed: undefined, description: undefined },
  ]);
  expect(() => parseDefinitions('pipelines: [')).toThrow();
  expect(parseDefinitions('image: alpine')).toEqual([]);
});

test('branch globs match like Bitbucket', () => {
  expect(matchesGlob('release/*', 'release/1.0')).toBe(true);
  expect(matchesGlob('release/*', 'release/1.0/hotfix')).toBe(false);
  expect(matchesGlob('**', 'feature/a/b')).toBe(true);
  expect(matchesGlob('{main,develop}', 'develop')).toBe(true);
  expect(matchesGlob('v1.?', 'v1x?')).toBe(false);
});

test('each ref offers only what can run on it', () => {
  const definitions = parseDefinitions(YML);
  const titles = (...args: Parameters<typeof choicesFor>) => choicesFor(...args).map((c) => c.title);
  expect(titles(definitions, 'branch', 'main')).toEqual(['Default pipeline', 'deploy', 'Pull request pipeline']);
  expect(titles(definitions, 'branch', 'release/2')[0]).toBe('Branch pipeline');
  expect(titles(definitions, 'tag', 'v2')).toEqual(['Tag pipeline', 'deploy']);
  expect(titles(definitions, 'commit', 'abc1234')).toEqual(['Default pipeline', 'deploy']);
});

test('the catch-all pattern is described in words', () => {
  const [pr] = choicesFor(parseDefinitions("pipelines:\n  pull-requests:\n    '**':\n      - step:\n          script: [ls]"), 'branch', 'main');
  expect(pr.subtitle).toBe('Defined for all branches');
});

test('run requests follow the API shapes for branches, commits and pull requests', () => {
  const [automatic, custom, pr] = choicesFor(parseDefinitions(YML), 'branch', 'main');
  expect(runRequest({ kind: 'branch', name: 'main', choice: automatic, variables: [] })).toEqual({
    target: { type: 'pipeline_ref_target', ref_type: 'branch', ref_name: 'main', commit: undefined, selector: undefined },
  });
  expect(runRequest({ kind: 'commit', name: 'abc', hash: 'abc123', choice: custom, variables: [{ key: 'API_TOKEN', value: 'x', secured: true }] })).toEqual({
    target: { type: 'pipeline_commit_target', commit: { type: 'commit', hash: 'abc123' }, selector: { type: 'custom', pattern: 'deploy' } },
    variables: [{ key: 'API_TOKEN', value: 'x', secured: true }],
  });
  const pullRequest = {
    id: 7,
    source: { branch: { name: 'main' }, commit: { hash: 'aaa' }, repository: null },
    destination: { branch: { name: 'develop' }, commit: { hash: 'bbb' }, repository: null },
  } as Parameters<typeof runRequest>[0]['pullRequest'];
  expect(runRequest({ kind: 'branch', name: 'main', choice: pr, pullRequest, variables: [] }).target).toEqual({
    type: 'pipeline_pullrequest_target',
    source: 'main',
    destination: 'develop',
    destination_commit: { hash: 'bbb' },
    commit: { hash: 'aaa' },
    pullrequest: { id: '7' },
    selector: { type: 'pull-requests', pattern: '**' },
  });
});

test.each([
  ['0 0 12 * * ? *', 'Every day at 12:00 UTC'],
  ['0 30 * * * ? *', 'Every hour at :30'],
  ['0 0/5 * * * ? *', 'Every 5 minutes'],
  ['0 15 0/6 * * ? *', 'Every 6 hours at :15'],
  ['0 0 9 ? * MON-FRI *', 'Weekdays at 09:00 UTC'],
  ['0 30 8 ? * MON *', 'Every Monday at 08:30 UTC'],
  ['0 0 8 ? * 1,7 *', 'Every Sunday and Saturday at 08:00 UTC'],
  ['0 0 6 21 * ? *', 'Monthly on the 21st at 06:00 UTC'],
  ['0 0 6 12 * ? *', 'Monthly on the 12th at 06:00 UTC'],
  ['0 0 6 L * ? *', 'Cron: 0 0 6 L * ? *'],
  ['30 0 6 * * ? *', 'Cron: 30 0 6 * * ? *'],
  ['nope', 'Cron: nope'],
])('%s reads as "%s"', (cron, words) => {
  expect(describeCron(cron)).toBe(words);
});

test('the schedule presets write cron that reads back', () => {
  const timing = { hour: 7, minute: 45, weekday: 6, day: 3 };
  expect(describeCron(buildCron({ ...timing, frequency: 'hourly' }))).toBe('Every hour at :45');
  expect(describeCron(buildCron({ ...timing, frequency: 'daily' }))).toBe('Every day at 07:45 UTC');
  expect(describeCron(buildCron({ ...timing, frequency: 'weekly' }))).toBe('Every Friday at 07:45 UTC');
  expect(describeCron(buildCron({ ...timing, frequency: 'monthly' }))).toBe('Monthly on the 3rd at 07:45 UTC');
});
