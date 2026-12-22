import { contrast, hexToOklch, oklchToHex, readableOn } from './color';

export type Scheme = 'light' | 'dark';

/** Text has to reach this on every background it is drawn on (WCAG AA). palette-test.ts checks it. */
export const READABLE = 4.5;
/** A filled control has its own label, so it only has to stand out from the page. */
const VISIBLE = 1.35;

/** Tones that carry meaning. They keep their hue whatever the accent is: red stays "failed". */
const status = {
  light: {
    success: '#0F6B31',
    successSoft: '#CDEFD6',
    danger: '#B3202A',
    dangerSoft: '#FFDBD9',
    warning: '#775000',
    warningSoft: '#FCE7B4',
    info: '#4744B0',
    infoSoft: '#DFDFFB',
    diffAdd: '#E2F6E7',
    diffAddStrong: '#B4E6C1',
    diffRemove: '#FCE8E6',
    diffRemoveStrong: '#F6C2BD',
  },
  dark: {
    success: '#6BD78F',
    successSoft: '#15402A',
    danger: '#FF9C94',
    dangerSoft: '#4E1F21',
    warning: '#EFC255',
    warningSoft: '#43330F',
    info: '#B3B1FA',
    infoSoft: '#2D2C5E',
    diffAdd: '#10291A',
    diffAddStrong: '#1F5434',
    diffRemove: '#331716',
    diffRemoveStrong: '#6B2A27',
  },
};

/**
 * - `background`: the one flat colour behind every screen
 * - `pane`: what glass looks like over it, for long lists and wherever glass isn't available
 * - `surface`: solid ground for code, diffs and logs
 * - `surfaceRaised`: headings within code, quiet pills
 * - `rim`: the edge of a pane
 *
 * Lightness and tint of everything that takes the accent's hue. `tint` is the most colour a tone may
 * have; a greyer accent gives a greyer app, and a grey one no colour at all.
 */
const neutrals = {
  light: {
    background: { l: 0.932, tint: 0.034 },
    pane: { l: 0.968, tint: 0.028 },
    surface: { l: 0.988, tint: 0.006 },
    surfaceRaised: { l: 0.9, tint: 0.032 },
    border: { l: 0.865, tint: 0.03 },
    rim: { l: 0.88, tint: 0.03 },
    text: { l: 0.21, tint: 0.03 },
    textMuted: { l: 0.445, tint: 0.035 },
    accentSoft: { l: 0.905, tint: 0.065 },
  },
  dark: {
    background: { l: 0.2, tint: 0.036 },
    pane: { l: 0.3, tint: 0.03 },
    surface: { l: 0.25, tint: 0.03 },
    surfaceRaised: { l: 0.36, tint: 0.034 },
    border: { l: 0.4, tint: 0.03 },
    rim: { l: 0.42, tint: 0.036 },
    text: { l: 0.965, tint: 0.012 },
    textMuted: { l: 0.8, tint: 0.03 },
    accentSoft: { l: 0.34, tint: 0.08 },
  },
};
type Neutral = keyof (typeof neutrals)['light'];

export type ThemeColors = Record<
  | keyof (typeof status)['light']
  | Neutral
  /** The accent, moved just enough to be readable as text and icons. */
  | 'accent'
  /** The accent as picked, for filled controls. `onAccent` goes on top. */
  | 'accentFill'
  /** The accent behind a switch's white knob. */
  | 'accentTrack'
  | 'onAccent',
  string
>;
export type ColorToken = keyof ThemeColors;

function build(accent: string, scheme: Scheme): ThemeColors {
  const { c, h } = hexToOklch(accent);
  const tones = Object.fromEntries(
    Object.entries(neutrals[scheme]).map(([name, { l, tint }]) => [name, oklchToHex({ l, c: tint * Math.min(1, c / 0.12), h })]),
  ) as Record<Neutral, string>;
  const away = scheme === 'light' ? 'darker' : 'lighter';
  const accentFill = readableOn(accent, [tones.background, tones.pane], VISIBLE, away);
  const white = '#FFFFFF';
  const ink = oklchToHex({ l: 0.16, c: Math.min(c, 0.03), h });
  return {
    ...status[scheme],
    ...tones,
    accent: readableOn(accent, [tones.background, tones.pane, tones.surface, tones.surfaceRaised, tones.accentSoft], READABLE, away),
    accentFill,
    accentTrack: readableOn(accentFill, ['#FFFFFF'], 1.8, 'darker'),
    // White looks best on saturated colours, so it wins whenever it is readable.
    onAccent: contrast(white, accentFill) >= READABLE ? white : contrast(ink, accentFill) >= READABLE ? ink : '#000000',
  };
}

const built = new Map<string, ThemeColors>();
export function paletteFor(accent: string, scheme: Scheme): ThemeColors {
  const key = `${accent}${scheme}`;
  let palette = built.get(key);
  if (!palette) {
    // Dragging around the colour wheel passes through hundreds of accents nobody keeps.
    if (built.size > 40) built.clear();
    palette = build(accent, scheme);
    built.set(key, palette);
  }
  return palette;
}
