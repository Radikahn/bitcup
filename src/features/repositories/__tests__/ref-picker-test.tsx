import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { renderApp } from '@/test-utils';

jest.setTimeout(30_000);
const REPO = '/repo/northwind/storefront-web';
const press = async (name: string | RegExp) => fireEvent.press(await screen.findByRole('button', { name }));

test('pipelines can be filtered by branch, and unfiltered again', async () => {
  await renderApp(`${REPO}/pipelines`);
  await press('All branches');
  await fireEvent.press(await screen.findByLabelText(/^feature\/cart-discounts/));
  expect(await screen.findByRole('button', { name: 'feature/cart-discounts' })).toBeTruthy();
  expect(screen.queryByLabelText('Search branches')).toBeNull();

  await press('feature/cart-discounts');
  expect(await screen.findByLabelText('feature/cart-discounts, selected')).toBeTruthy();
  expect(screen.queryByRole('radio', { name: 'Tags' })).toBeNull();
  await press('All branches');
  expect(await screen.findByRole('button', { name: 'All branches' })).toBeTruthy();
});

test('a pipeline can run on a tag, and a pull request can change its destination', async () => {
  await renderApp(`${REPO}/pipelines/run`);
  await fireEvent.press(await screen.findByText('main'));
  await fireEvent.press(await screen.findByRole('radio', { name: 'Tags' }));
  await fireEvent.press(await screen.findByLabelText('v1.0.0'));
  expect(await screen.findByText('v1.0.0')).toBeTruthy();

  await act(() => router.push(`${REPO}/pull-requests/6/edit`));
  await fireEvent.press(await screen.findByLabelText('Into: main'));
  await fireEvent.changeText(await screen.findByLabelText('Search branches'), 'faster');
  await fireEvent.press(await screen.findByLabelText(/^chore\/faster-builds/));
  expect(await screen.findByLabelText('Into: chore/faster-builds')).toBeTruthy();
});
