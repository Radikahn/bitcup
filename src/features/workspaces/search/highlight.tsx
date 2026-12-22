import { Text, useColors } from '@/ui';

/** Splits text into plain and matched runs. Ranges are [start, end) and may overlap. */
export function segments(text: string, ranges: [number, number][]): { text: string; match: boolean }[] {
  const out: { text: string; match: boolean }[] = [];
  let at = 0;
  for (const [start, end] of [...ranges].sort((a, b) => a[0] - b[0])) {
    const from = Math.max(at, start);
    if (end <= from || from >= text.length) continue;
    if (from > at) out.push({ text: text.slice(at, from), match: false });
    out.push({ text: text.slice(from, end), match: true });
    at = end;
  }
  if (at < text.length) out.push({ text: text.slice(at), match: false });
  return out;
}

export function findAll(text: string, term: string): [number, number][] {
  const out: [number, number][] = [];
  const haystack = text.toLowerCase();
  const needle = term.toLowerCase();
  if (!needle) return out;
  for (let i = haystack.indexOf(needle); i >= 0; i = haystack.indexOf(needle, i + needle.length)) out.push([i, i + needle.length]);
  return out;
}

/** Marked runs, for use inside a <Text>. */
export function Highlighted({ text, ranges }: { text: string; ranges: [number, number][] }) {
  const colors = useColors();
  return segments(text, ranges).map((s, i) =>
    s.match ? (
      <Text key={i} variant="mono" style={{ backgroundColor: colors.warningSoft, fontWeight: '700', fontFamily: undefined, fontSize: undefined, lineHeight: undefined }}>
        {s.text}
      </Text>
    ) : (
      s.text
    ),
  );
}
