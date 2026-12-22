import { render, screen } from '@testing-library/react-native';

import { ApiError } from '@/api/errors';
import type { PagedResult } from '@/api/hooks';
import { PagedList, Text } from '@/ui';

const result = (over: Partial<PagedResult<string>>) => ({ items: ['One'], isPending: false, isError: false, refetch: jest.fn(), ...over }) as unknown as PagedResult<string>;
const list = (over: Partial<PagedResult<string>> = {}) => (
  <PagedList
    result={result(over)}
    keyExtractor={(item) => item}
    renderItem={(item) => <Text>{item}</Text>}
    empty={{ title: 'Nothing' }}
    ListFooterComponent={<Text>The end</Text>}
  />
);

test("a list's own footer is shown, below any paging status", async () => {
  await render(list());
  expect(screen.getByText('The end')).toBeTruthy();
  await screen.rerender(list({ isError: true, isFetchNextPageError: true, error: new ApiError('network', 'Offline') } as never));
  expect(screen.getByText('Offline')).toBeTruthy();
  expect(screen.getByText('The end')).toBeTruthy();
});
