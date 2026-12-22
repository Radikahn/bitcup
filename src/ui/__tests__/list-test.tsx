import { render, screen } from '@testing-library/react-native';

import { Avatar } from '../avatar';
import { IconButton } from '../controls';
import { Row } from '../list';

test('a row that only shows information is not announced as dimmed', async () => {
  await render(<Row title="Main branch" subtitle="main" />);
  expect(JSON.stringify(screen.toJSON())).not.toContain('"disabled":true');
});

test('a plain row keeps the buttons beside it reachable', async () => {
  await render(<Row title="notes.txt" trailing={<IconButton icon="delete" label="Delete notes.txt" onPress={() => {}} />} />);
  expect(screen.getByRole('button', { name: 'Delete notes.txt' })).toBeTruthy();
});

test('an avatar leaves saying the name to the text beside it', async () => {
  await render(<Row title="Priya Natarajan" leading={<Avatar account={{ display_name: 'Priya Natarajan' }} />} />);
  expect(screen.queryByLabelText('Priya Natarajan')).toBeNull();
  expect(screen.getAllByText('Priya Natarajan')).toHaveLength(1);
});
