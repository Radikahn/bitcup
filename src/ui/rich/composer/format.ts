export interface Selection {
  start: number;
  end: number;
}
export interface Edited {
  text: string;
  selection: Selection;
}

/** Surrounds the selection with a marker, or removes one that is already there. */
export function wrap(text: string, { start, end }: Selection, marker: string): Edited {
  const size = marker.length;
  const selected = text.slice(start, end);
  if (text.slice(start - size, start) === marker && text.slice(end, end + size) === marker) {
    return { text: text.slice(0, start - size) + selected + text.slice(end + size), selection: { start: start - size, end: end - size } };
  }
  // Markdown ignores markers with spaces just inside them, and double taps select a trailing space.
  const lead = selected.length - selected.trimStart().length;
  const core = selected.trim();
  const from = core ? start + lead : start;
  const to = from + core.length;
  return { text: text.slice(0, from) + marker + core + marker + text.slice(core ? to : end), selection: { start: from + size, end: to + size } };
}

/** Turns the selection into a link and leaves the part still to be typed selected. */
export function link(text: string, { start, end }: Selection): Edited {
  const selected = text.slice(start, end);
  const isUrl = /^https?:\/\/\S+$/.test(selected);
  const label = isUrl || !selected ? 'text' : selected;
  const url = isUrl ? selected : 'https://';
  const at = start + (isUrl || !selected ? 1 : label.length + 3);
  return { text: `${text.slice(0, start)}[${label}](${url})${text.slice(end)}`, selection: { start: at, end: at + (isUrl || !selected ? label.length : url.length) } };
}

/** Starts every selected line with a bullet, or removes the bullets if all have one. */
export function list(text: string, { start, end }: Selection): Edited {
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const next = text.indexOf('\n', end);
  const to = next < 0 ? text.length : next;
  const lines = text.slice(from, to).split('\n');
  const remove = lines.every((l) => l.startsWith('- '));
  const changed = lines.map((l) => (remove ? l.slice(2) : `- ${l}`)).join('\n');
  const step = remove ? -2 : 2;
  return {
    text: text.slice(0, from) + changed + text.slice(to),
    selection: { start: Math.max(from, start + step), end: Math.max(from, end + step * lines.length) },
  };
}

/** Puts the selection, or `fallback` after the current line, in a fenced block on lines of its own. */
export function block(text: string, { start, end }: Selection, info = '', fallback = ''): Edited {
  if (start === end) {
    const next = text.indexOf('\n', start);
    start = end = next < 0 ? text.length : next;
  }
  const content = text.slice(start, end) || fallback;
  // The fence must be longer than any inside it.
  const longest = Math.max(2, ...[...content.matchAll(/`{3,}/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  const before = text.slice(0, start);
  const after = text.slice(end);
  const opening = `${before && !before.endsWith('\n') ? '\n' : ''}${fence}${info}\n`;
  const at = before.length + opening.length;
  return {
    text: `${before}${opening}${content}\n${fence}${after.startsWith('\n') ? '' : '\n'}${after}`,
    selection: { start: at, end: at + content.length },
  };
}
