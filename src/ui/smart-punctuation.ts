const SMART = /[“”„‟‘’‚‛—]/;
/** More than a few characters at once is a paste, which is kept as it was copied. */
const TYPED = 4;

/**
 * Undoes iOS smart punctuation, which turns `"a" --b` into `“a” —b` as it is typed and breaks code.
 * React Native has no prop to switch it off. Only what was just typed changes.
 */
export function straighten(before: string, after: string): string {
  if (!SMART.test(after)) return after;
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (end < before.length - start && end < after.length - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  const typed = after.slice(start, after.length - end);
  if (typed.length > TYPED || !SMART.test(typed)) return after;
  const replaced = before.slice(start, before.length - end);
  const plain = typed.replace(/[“”„‟]/g, '"').replace(/[‘’‚‛]/g, "'");
  // iOS puts a dash in place of the first hyphen when the second is typed. On its own, it was meant.
  return after.slice(0, start) + (replaced.includes('-') ? plain.replace(/—/g, '--') : plain) + after.slice(after.length - end);
}
