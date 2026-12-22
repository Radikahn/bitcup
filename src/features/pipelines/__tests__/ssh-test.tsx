import { act, fireEvent, screen } from '@testing-library/react-native';

import { renderApp } from '@/test-utils';

const wait = (ms: number) => act(() => jest.advanceTimersByTimeAsync(ms));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

test('a known host can be added, starting from an empty form', async () => {
  await renderApp('/repo/northwind/storefront-web/pipelines/settings/ssh');
  await wait(500);
  await fireEvent.press(screen.getByRole('button', { name: 'Add host' }));
  await fireEvent.changeText(screen.getByLabelText('Host name'), 'git.example.com');
  await fireEvent.changeText(screen.getByLabelText('Host public key'), 'git.example.com ssh-ed25519 AAAAC3Nz');
  await fireEvent.press(screen.getAllByRole('button', { name: 'Add host' }).at(-1)!);
  await wait(500);
  expect(screen.getByText('git.example.com')).toBeTruthy();
});
