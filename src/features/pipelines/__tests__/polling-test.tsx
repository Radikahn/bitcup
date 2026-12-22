import { act } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';

import { usePolling } from '../polling';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('watching for a long time asks less often, to stay inside the request limit', async () => {
  const refresh = jest.fn();
  await renderRouter({
    index: function Screen() {
      usePolling(true, refresh, 5000);
      return null;
    },
  });
  const count = async (ms: number) => {
    refresh.mockClear();
    await act(() => jest.advanceTimersByTimeAsync(ms));
    return refresh.mock.calls.length;
  };
  expect(await count(120_000)).toBeGreaterThanOrEqual(23);
  expect(await count(120_000)).toBeLessThanOrEqual(9);
});
