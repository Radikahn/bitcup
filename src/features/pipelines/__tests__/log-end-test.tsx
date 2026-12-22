import { act, fireEvent, screen } from '@testing-library/react-native';

import * as demo from '@/mocks/demo';
import { renderApp } from '@/test-utils';

afterEach(() => jest.restoreAllMocks());

const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

test('the last lines are read even if the step finishes while the log is being asked for', async () => {
  jest.useFakeTimers();
  const real = demo.demoTransport;
  let written = 'first line\n';
  let finished = false;
  let delay = 0;
  let asked = 0;
  jest.spyOn(demo, 'demoTransport').mockImplementation(async (url, init) => {
    if (url.endsWith('/log')) {
      asked++;
      const from = Number(/bytes=(\d+)-/.exec((init.headers as Record<string, string>).Range)![1]);
      const text = written.slice(from);
      const range = `bytes ${from}-${written.length - 1}/${written.length}`;
      await new Promise((resolve) => setTimeout(resolve, delay));
      return { status: text ? 206 : 416, headers: { get: (name) => (text && name === 'Content-Range' ? range : null) }, text: async () => text };
    }
    const response = await real(url, init);
    if (!url.includes('/steps?')) return response;
    const page = JSON.parse(await response.text());
    page.values[0].state = finished
      ? { name: 'COMPLETED', result: { name: 'FAILED' } }
      : { name: 'IN_PROGRESS', stage: { name: 'RUNNING' } };
    return { ...response, status: 200, headers: { get: () => null }, text: async () => JSON.stringify(page) };
  });
  await renderApp('/repo/northwind/storefront-web/pipelines/46');
  await wait(500);
  await fireEvent.press(screen.getByRole('link', { name: /^Test, Running/ }));
  await wait(500);
  expect(screen.getByText('first line')).toBeTruthy();

  delay = 10_000;
  asked = 0;
  await wait(4000);
  expect(asked).toBe(1);
  written += 'Build failed: out of memory\n';
  finished = true;
  await wait(30_000);
  expect(screen.getByText('Build failed: out of memory')).toBeTruthy();
});
