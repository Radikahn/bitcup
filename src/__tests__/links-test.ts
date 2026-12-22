import { screen, type renderRouter } from 'expo-router/testing-library';

import { links, pipelineFromUrl } from '@/lib/links';
import { renderApp } from '@/test-utils';

const repo = { workspace: 'northwind', repo: 'storefront-web' };
const SLOW = 30_000;
/** `screen` has everything `renderRouter` returns, but its type leaves that out. */
const segments = () => (screen as unknown as Awaited<ReturnType<typeof renderRouter>>).getSegments();

/** Enough of an argument for every link to be called. */
const samples: { [K in keyof typeof links]: Parameters<(typeof links)[K]> } = {
  repo: [repo],
  newRepo: ['northwind'],
  source: [repo, 'feature/cart-discounts', 'src'],
  file: [repo, 'src/cart/cart.ts', 'main', 3],
  commits: [repo],
  commit: [repo, 'main'],
  branches: [repo],
  tags: [repo],
  downloads: [repo],
  pullRequests: [repo],
  pullRequest: [repo, 1],
  pullRequestFiles: [repo, 1],
  newPullRequest: [repo],
  pipelines: [repo],
  pipeline: [repo, '46'],
  runPipeline: [repo, 'main'],
  deployments: [repo],
  pipelineSettings: [repo],
  workspace: ['northwind'],
  project: ['northwind', 'STORE'],
  user: ['northwind', '{user}'],
  snippets: ['northwind'],
  snippet: ['northwind', 'abc'],
  repoSettings: [repo],
  projectSettings: ['northwind', 'STORE'],
  workspaceSettings: ['northwind'],
  accountKeys: [],
  addAccount: [],
};

test.each(Object.keys(links) as (keyof typeof links)[])(
  'links.%s has a screen',
  async (name) => {
    const href = (links[name] as (...args: unknown[]) => string)(...samples[name]);
    await renderApp(href);
    expect(screen).toHavePathname(decodeURI(href.split('?')[0]));
    expect(segments()).not.toContain('+not-found');
  },
  SLOW,
);

test('a path without a screen is noticed', async () => {
  await renderApp('/repo/northwind/storefront-web/nowhere');
  expect(segments()).toContain('+not-found');
});

test("Pipelines' own build links open in the app, and nobody else's do", () => {
  const run = links.pipeline(repo, '188');
  expect(pipelineFromUrl('https://bitbucket.org/northwind/storefront-web/addon/pipelines/home#!/results/188')).toBe(run);
  expect(pipelineFromUrl('https://bitbucket.org/northwind/storefront-web/pipelines/results/188/steps/x')).toBe(run);
  expect(pipelineFromUrl('https://ci.example.com/northwind/storefront-web/pipelines/results/188')).toBeUndefined();
  expect(pipelineFromUrl('https://bitbucket.org/northwind/storefront-web')).toBeUndefined();
  expect(pipelineFromUrl('https://bitbucket.org/100%/storefront-web/pipelines/results/188')).toBeUndefined();
});
