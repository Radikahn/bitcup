import { straighten } from '../smart-punctuation';

test('quotes and dashes that iOS changed while typing go back to plain ones', () => {
  expect(straighten('a = ', 'a = “')).toBe('a = "');
  expect(straighten('a = "b', 'a = "b”')).toBe('a = "b"');
  expect(straighten('it s', 'it’s')).toBe("it's");
  expect(straighten('run -flag', 'run —flag')).toBe('run --flag');
  expect(straighten('x-', 'x—')).toBe('x--');
  // Two keys arriving together, after the first was already put right.
  expect(straighten('("', '(“h')).toBe('("h');
});

test('what was already there, pasted, or meant stays', () => {
  expect(straighten('“kept” ', '“kept” x')).toBe('“kept” x');
  expect(straighten('', '“Pasted text” — all of it')).toBe('“Pasted text” — all of it');
  expect(straighten('a ', 'a —')).toBe('a —');
  expect(straighten('“a”b', '“a”')).toBe('“a”');
});
