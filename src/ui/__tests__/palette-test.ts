import { contrast, hexToHsv, hexToOklch, hsvToHex, oklchToHex, parseHex } from '../color';
import { paletteFor, READABLE, type ColorToken } from '../palette';

/** Every part of the wheel, from vivid to grey and from bright to black. */
const accents: string[] = [];
for (let h = 0; h < 360; h += 15) {
  for (const s of [0, 0.35, 0.7, 1]) {
    for (const v of [0, 0.3, 0.65, 1]) accents.push(hsvToHex({ h, s, v }));
  }
}

const PAGES: ColorToken[] = ['background', 'pane', 'surface', 'surfaceRaised'];
const TEXT: [text: ColorToken, backgrounds: ColorToken[]][] = [
  ['text', [...PAGES, 'accentSoft']],
  ['textMuted', PAGES],
  ['accent', [...PAGES, 'accentSoft']],
  ['onAccent', ['accentFill']],
  ['success', ['background', 'pane', 'surface', 'successSoft']],
  ['danger', ['background', 'pane', 'surface', 'dangerSoft']],
  ['warning', ['background', 'pane', 'surface', 'warningSoft']],
  ['info', ['background', 'pane', 'surface', 'infoSoft']],
];

test.each(['light', 'dark'] as const)('any accent leaves %s text readable', (scheme) => {
  const failures = new Set<string>();
  for (const accent of accents) {
    const colors = paletteFor(accent, scheme);
    for (const [text, backgrounds] of TEXT) {
      for (const background of backgrounds) {
        const ratio = contrast(colors[text], colors[background]);
        if (ratio < READABLE) failures.add(`${accent}: ${text} on ${background} is ${ratio.toFixed(2)}`);
      }
    }
  }
  expect([...failures]).toEqual([]);
});

test('a filled button keeps the picked colour unless it would vanish into the page', () => {
  expect(paletteFor('#FF5A36', 'light').accentFill).toBe('#FF5A36');
  expect(paletteFor('#FF5A36', 'dark').accentFill).toBe('#FF5A36');
  for (const scheme of ['light', 'dark'] as const) {
    for (const accent of accents) {
      const { accentFill, background } = paletteFor(accent, scheme);
      expect(contrast(accentFill, background)).toBeGreaterThan(1.3);
    }
  }
});

test('the white knob of a switch shows up against any accent', () => {
  for (const accent of accents) {
    for (const scheme of ['light', 'dark'] as const) expect(contrast('#FFFFFF', paletteFor(accent, scheme).accentTrack)).toBeGreaterThan(1.75);
  }
});

test('a grey accent gives a grey app', () => {
  const { background, text, accent } = paletteFor('#808080', 'light');
  for (const hex of [background, text, accent]) expect(hexToOklch(hex).c).toBeLessThan(0.002);
});

test('colours survive being converted and back', () => {
  for (const hex of ['#0B7F86', '#FF5A36', '#FFFFFF', '#000000', '#7A7A7A', '#12FF00']) {
    expect(hsvToHex(hexToHsv(hex))).toBe(hex);
    expect(contrast(oklchToHex(hexToOklch(hex)), hex)).toBeLessThan(1.02);
  }
});

test('hex codes are read the way people type them', () => {
  expect(parseHex(' #0b7f86 ')).toBe('#0B7F86');
  expect(parseHex('0b7f86')).toBe('#0B7F86');
  expect(parseHex('f0a')).toBe('#FF00AA');
  expect(parseHex('#12345')).toBeUndefined();
  expect(parseHex('teal')).toBeUndefined();
});
