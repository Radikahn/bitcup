const TAB = 4;
// Characters that reorder or hide code without being visible (the "Trojan Source" attack).
// eslint-disable-next-line no-control-regex
const INVISIBLE = /[\u0000-\u0008\u000b-\u001f\u200b\u200e\u200f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/g;

/**
 * Source text as it should appear on screen: tabs become spaces, because native text lays them out
 * on its own grid, and invisible control characters become visible. Copying always uses the source.
 */
export function displayText(source: string): string {
  let text = source;
  if (text.includes('\t')) {
    let out = '';
    for (const part of text.split(/(\t)/)) out += part === '\t' ? ' '.repeat(TAB - (out.length % TAB)) : part;
    text = out;
  }
  return text.replace(INVISIBLE, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** Width in monospace columns; East Asian characters and emoji take about two. */
export function columns(text: string): number {
  let wide = 0;
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) >= 0x1100) wide++;
  return text.length + wide;
}
