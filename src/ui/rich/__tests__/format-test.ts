import { block, link, list, wrap, type Edited } from '../composer/format';

/** Reads and shows the selection as [brackets], or | for a cursor. */
const at = (marked: string) => {
  if (marked.includes('|')) return [marked.replace('|', ''), { start: marked.indexOf('|'), end: marked.indexOf('|') }] as const;
  return [marked.replace('[', '').replace(']', ''), { start: marked.indexOf('['), end: marked.indexOf(']') - 1 }] as const;
};
const show = ({ text, selection: { start, end } }: Edited) => (start === end ? `${text.slice(0, start)}|${text.slice(start)}` : `${text.slice(0, start)}[${text.slice(start, end)}]${text.slice(end)}`);

test('bold wraps the selection, leaves spaces outside, and toggles off', () => {
  expect(show(wrap(...at('a [word] b'), '**'))).toBe('a **[word]** b');
  expect(show(wrap(...at('a [word ]b'), '**'))).toBe('a **[word]** b');
  expect(show(wrap(...at('a **[word]** b'), '**'))).toBe('a [word] b');
  expect(show(wrap(...at('a |'), '**'))).toBe('a **|**');
});

test('links select the part still to be typed', () => {
  const linked = (marked: string) => {
    const { text, selection } = link(...at(marked));
    return [text, text.slice(selection.start, selection.end)];
  };
  expect(linked('see [docs]')).toEqual(['see [docs](https://)', 'https://']);
  expect(linked('see [https://example.com]')).toEqual(['see [text](https://example.com)', 'text']);
  expect(linked('see |')).toEqual(['see [text](https://)', 'text']);
});

test('lists cover every selected line and toggle off', () => {
  expect(list(...at('a\n[b\nc]\nd')).text).toBe('a\n- b\n- c\nd');
  expect(list(...at('a\n[- b\n- c]\nd')).text).toBe('a\nb\nc\nd');
  expect(show(list(...at('ab|')))).toBe('- ab|');
});

test('blocks get lines of their own and never split the one being written', () => {
  expect(show(block(...at('On| it'), 'suggestion', 'x'))).toBe('On it\n```suggestion\n[x]\n```\n');
  expect(show(block(...at('a\n[b]\nc')))).toBe('a\n```\n[b]\n```\nc');
  expect(block(...at('[```\nx\n```]')).text).toBe('````\n```\nx\n```\n````\n');
});
