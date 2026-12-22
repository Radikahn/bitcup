import { act, screen } from '@testing-library/react-native';

import * as demo from '@/mocks/demo';
import { renderApp } from '@/test-utils';

/** Tests have no layout, so nothing ever scrolls to the end by itself. */
let mockReachEnd: () => void;
jest.mock('@shopify/flash-list', () => {
  const actual = jest.requireActual('@shopify/flash-list');
  const { createElement } = jest.requireActual('react');
  return {
    ...actual,
    FlashList: (props: { onEndReached: () => void }) => {
      mockReachEnd = props.onEndReached;
      return createElement(actual.FlashList, props);
    },
  };
});

afterEach(() => jest.restoreAllMocks());

const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

test('watching a long list costs no more requests than a short one', async () => {
  jest.useFakeTimers();
  let requests = 0;
  const real = demo.demoTransport;
  // Pages of two, so that the sample runs fill several.
  jest.spyOn(demo, 'demoTransport').mockImplementation((url, init) => {
    if (url.includes('storefront-web/pipelines?')) requests++;
    return real(url.replace('pagelen=25', 'pagelen=2'), init);
  });
  await renderApp('/repo/northwind/storefront-web/pipelines');
  await wait(1000);
  requests = 0;
  await wait(20_000);
  const short = requests;

  for (let page = 2; page <= 4; page++) {
    await act(async () => mockReachEnd());
    await wait(500);
  }
  expect(screen.getByText('#39 main')).toBeTruthy();
  requests = 0;
  await wait(20_000);
  expect(requests).toBeGreaterThan(0);
  expect(requests).toBeLessThanOrEqual(short + 1);
});

test('refreshing stops once Bitbucket says there were too many requests', async () => {
  jest.useFakeTimers();
  let limited = false;
  let requests = 0;
  const real = demo.demoTransport;
  jest.spyOn(demo, 'demoTransport').mockImplementation(async (url, init) => {
    if (!url.includes('/steps?')) return real(url, init);
    requests++;
    return limited ? { status: 429, headers: { get: () => null }, text: async () => '' } : real(url, init);
  });
  await renderApp('/repo/northwind/storefront-web/pipelines/46');
  await wait(1000);
  limited = true;
  await wait(6000);
  requests = 0;
  await wait(10_000);
  expect(requests).toBe(0);
});
