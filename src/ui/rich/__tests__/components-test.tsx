import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { useState, type ReactElement } from 'react';
import { Alert, Text } from 'react-native';

import type { Comment } from '@/api/models';
import { CodeView, CommentComposer, CommentThread, DiffView, Markdown, setTask, type CommentThreadProps } from '..';
import { me, SAMPLE_COMMENTS, SAMPLE_DIFF, SAMPLE_THREAD } from '../dev/samples';

const show = (element: ReactElement) => renderRouter({ index: () => <Text>Home</Text>, screen: () => element }, { initialUrl: '/screen' });

const alert = jest.spyOn(Alert, 'alert');
beforeEach(() => alert.mockReset());
/** Presses a button of the alert that is showing. */
const answer = async (text: string) => {
  const buttons = alert.mock.lastCall![2]!;
  await act(async () => buttons.find((b) => b.text === text)!.onPress!());
};

describe('CommentComposer', () => {
  test('sends trimmed text and clears', async () => {
    const onSubmit = jest.fn(async () => {});
    await show(<CommentComposer onSubmit={onSubmit} />);
    expect(screen.getByRole('button', { name: 'Comment' })).toBeDisabled();
    await fireEvent.changeText(screen.getByLabelText('Write a comment'), '  Hello  ');
    await fireEvent.press(screen.getByRole('button', { name: 'Comment' }));
    expect(onSubmit).toHaveBeenCalledWith('Hello');
    expect(screen.getByLabelText('Write a comment').props.value).toBe('');
  });

  test('keeps the draft and shows the error when sending fails', async () => {
    await show(<CommentComposer onSubmit={() => Promise.reject(new Error('No luck'))} />);
    await fireEvent.changeText(screen.getByLabelText('Write a comment'), 'Hello');
    await fireEvent.press(screen.getByRole('button', { name: 'Comment' }));
    await waitFor(() => expect(alert).toHaveBeenCalled());
    expect(screen.getByLabelText('Write a comment').props.value).toBe('Hello');
    expect(screen.getByRole('button', { name: 'Comment' })).toBeEnabled();
  });

  test('previews what will be sent', async () => {
    await show(<CommentComposer onSubmit={async () => {}} />);
    await fireEvent.changeText(screen.getByLabelText('Write a comment'), 'So **bold**');
    await fireEvent.press(screen.getByText('Preview'));
    expect(screen.getByText('bold')).toBeTruthy();
    expect(screen.queryByText(/\*\*/)).toBeNull();
  });

  test('asks before cancelling with unsent text', async () => {
    const onCancel = jest.fn();
    await show(<CommentComposer onSubmit={async () => {}} onCancel={onCancel} />);
    await fireEvent.changeText(screen.getByLabelText('Write a comment'), 'Hello');
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(alert.mock.lastCall![0]).toBe('Discard your text?');
    await answer('Cancel');
    expect(onCancel).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    await answer('Discard');
    expect(onCancel).toHaveBeenCalled();
  });

  test('brings back a named draft after unmounting', async () => {
    const composer = <CommentComposer draftKey="test" onSubmit={async () => {}} />;
    function Toggle() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <Text onPress={() => setOpen(!open)}>Toggle</Text>
          {open ? composer : null}
        </>
      );
    }
    await show(<Toggle />);
    await fireEvent.changeText(screen.getByLabelText('Write a comment'), 'Half a thought');
    await fireEvent.press(screen.getByText('Toggle'));
    expect(screen.queryByLabelText('Write a comment')).toBeNull();
    await fireEvent.press(screen.getByText('Toggle'));
    expect(screen.getByLabelText('Write a comment').props.value).toBe('Half a thought');
  });
});

describe('CommentThread', () => {
  const thread = (props: Partial<CommentThreadProps> = {}) => <CommentThread thread={SAMPLE_THREAD} currentUserUuid={me.uuid} {...props} />;

  test('offers only actions that are handled and allowed', async () => {
    await show(thread());
    expect(screen.queryAllByRole('button', { name: /Reply|Resolve|Edit|Delete|Create task/ })).toHaveLength(0);
    await show(thread({ onEdit: async () => {}, onReply: async () => {} }));
    const own = SAMPLE_THREAD.filter((c) => c.user?.uuid === me.uuid && !c.deleted).length;
    expect(own).toBeLessThan(SAMPLE_THREAD.length);
    expect(screen.getAllByRole('button', { name: 'Edit' })).toHaveLength(own);
    expect(screen.getAllByRole('button', { name: 'Reply' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Delete' })).toBeNull();
  });

  test('deletes only after confirming', async () => {
    const onDelete = jest.fn(async () => {});
    await show(thread({ onDelete }));
    await fireEvent.press(screen.getAllByRole('button', { name: 'Delete' })[0]);
    await answer('Cancel');
    expect(onDelete).not.toHaveBeenCalled();
    await fireEvent.press(screen.getAllByRole('button', { name: 'Delete' })[0]);
    await answer('Delete');
    expect(onDelete).toHaveBeenCalledWith(SAMPLE_THREAD.find((c) => c.user?.uuid === me.uuid));
  });

  test('offers a suggestion in replies only on a thread about code', async () => {
    const onReply = jest.fn(async () => {});
    await show(<CommentThread thread={[{ ...SAMPLE_THREAD[0], inline: undefined }]} currentUserUuid={me.uuid} onReply={onReply} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Reply' }));
    expect(screen.queryByRole('button', { name: 'Suggest a change' })).toBeNull();
  });

  test('replies to the root', async () => {
    const onReply = jest.fn(async () => {});
    await show(thread({ onReply }));
    await fireEvent.press(screen.getByRole('button', { name: 'Reply' }));
    await fireEvent.changeText(screen.getByLabelText('Write a reply'), 'Sure');
    await fireEvent.press(screen.getByRole('button', { name: 'Reply' }));
    expect(onReply).toHaveBeenCalledWith(SAMPLE_THREAD[0], 'Sure');
    expect(screen.queryByLabelText('Write a reply')).toBeNull();
  });

  test('folds a resolved thread and says who resolved it', async () => {
    const resolved: Comment[] = [{ ...SAMPLE_THREAD[0], resolution: { type: 'comment_resolution', user: me, created_on: SAMPLE_THREAD[0].created_on } as Comment['resolution'] }, ...SAMPLE_THREAD.slice(1)];
    const onSetResolved = jest.fn(async () => {});
    await show(thread({ thread: resolved, onSetResolved }));
    expect(screen.queryByText(SAMPLE_THREAD[0].content.raw)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: /^Resolved by Sam Rivera/ }));
    expect(screen.getByText(SAMPLE_THREAD[0].content.raw)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Reopen' }));
    expect(onSetResolved).toHaveBeenCalledWith(resolved[0], false);
  });
});

describe('Markdown', () => {
  test('a very long list arrives in parts', async () => {
    await show(<Markdown content={Array.from({ length: 1_000 }, (_, i) => `- Item ${i}.`).join('\n')} />);
    expect(screen.getAllByText(/^Item/)).toHaveLength(200);
    await fireEvent.press(screen.getByRole('button', { name: 'Show all 1000 items' }));
    expect(screen.getAllByText(/^Item/)).toHaveLength(1_000);
  });

  test('ticks the right task in the source', async () => {
    const source = '- [ ] One\n- [x] Two\n  - [ ] Three';
    function Tasks() {
      const [text, setText] = useState(source);
      return (
        <>
          <Markdown content={text} onToggleTask={(i, checked) => setText(setTask(text, i, checked))} />
          <Text testID="source">{text}</Text>
        </>
      );
    }
    await show(<Tasks />);
    await fireEvent.press(screen.getByRole('checkbox', { name: 'Three' }));
    expect(screen.getByTestId('source')).toHaveTextContent('- [ ] One - [x] Two - [x] Three');
    expect(screen.getByRole('checkbox', { name: 'Three' })).toBeChecked();
  });

  test('shows unsafe links as plain text', async () => {
    await show(<Markdown content={'[press](javascript:alert(1)) and [fine](https://example.com)'} />);
    expect(screen.getAllByRole('link')).toHaveLength(1);
    expect(screen.getByRole('link')).toHaveTextContent('fine');
  });
});

describe('DiffView', () => {
  test('shows files, lines and threads, and reports the pressed side', async () => {
    const onPressLine = jest.fn();
    await show(<DiffView diff={SAMPLE_DIFF} comments={SAMPLE_COMMENTS} onPressLine={onPressLine} renderThread={(t) => <Text>{`Thread of ${t.length}`}</Text>} />);
    expect(await screen.findByLabelText('6 files, 12 added, 4 removed')).toBeTruthy();
    expect(screen.getAllByText(/^Thread of/).length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByLabelText(/^Removed 29: export function total/), { nativeEvent: {} });
    expect(onPressLine).toHaveBeenLastCalledWith({ path: 'src/cart/cart.ts', from: 29 });
    await fireEvent.press(screen.getByLabelText(/^Added 2: import/), { nativeEvent: {} });
    expect(onPressLine).toHaveBeenLastCalledWith({ path: 'src/cart/cart.ts', to: 2 });
  });

  test('folds a file', async () => {
    await show(<DiffView diff={SAMPLE_DIFF} />);
    const header = await screen.findAllByLabelText(/^cart\.ts, in src\/cart/);
    expect(screen.getAllByLabelText(/^Added 2: import/).length).toBeGreaterThan(0);
    await fireEvent.press(header[0]);
    expect(screen.queryByLabelText(/^Added 2: import/)).toBeNull();
  });

  test('claims nothing about a diff that is still loading', async () => {
    await show(<DiffView diff={undefined} header={<Text>Loading diff</Text>} />);
    expect(screen.getByText('Loading diff')).toBeTruthy();
    expect(screen.queryByText('No changes')).toBeNull();
  });

  test('says when nothing changed', async () => {
    await show(<DiffView diff="" />);
    expect(await screen.findByText('No changes')).toBeTruthy();
  });
});

test('CodeView shows lines and handles empty files', async () => {
  await show(<CodeView code={'const a = 1;\n\nlet b;'} path="a.ts" />);
  expect(screen.getByText('3 lines · 20 B · TypeScript')).toBeTruthy();
  await show(<CodeView code="" path="a.ts" />);
  expect(screen.getByText('Empty file')).toBeTruthy();
});

test('the size counts bytes, as Bitbucket does, not characters', async () => {
  await show(<CodeView code="日本 🎉" path="a.txt" />);
  expect(screen.getByText('1 line · 11 B')).toBeTruthy();
});
