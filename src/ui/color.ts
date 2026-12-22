/**
 * Colour maths for building a whole palette from one accent. OKLCH keeps perceived lightness apart
 * from hue, so a fixed lightness stays about as readable whatever hue someone picks.
 */
export interface Oklch {
  l: number;
  c: number;
  /** Degrees. */
  h: number;
}
export interface Hsv {
  /** Degrees. */
  h: number;
  s: number;
  v: number;
}
type Rgb = [number, number, number];

const clamp = (n: number, low = 0, high = 1) => Math.min(high, Math.max(low, n));
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLinear = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const toRgb = (hex: string): Rgb => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as Rgb;
const toHex = (rgb: Rgb) =>
  `#${rgb.map((c) => Math.round(clamp(c) * 255).toString(16).padStart(2, '0')).join('')}`.toUpperCase();

/** Reads `#1a2b3c`, `1A2B3C` or `abc`, as people paste them. Undefined for anything else. */
export function parseHex(text: string): string | undefined {
  const digits = /^#?([\da-f]{6}|[\da-f]{3})$/i.exec(text.trim())?.[1];
  if (!digits) return undefined;
  return `#${digits.length === 3 ? [...digits].map((d) => d + d).join('') : digits}`.toUpperCase();
}

/** WCAG contrast ratio of two hex colours, from 1 to 21. */
export function contrast(a: string, b: string): number {
  const [low, high] = [a, b]
    .map((hex) => {
      const [red, green, blue] = toRgb(hex).map(toLinear);
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
    })
    .sort((x, y) => x - y);
  return (high + 0.05) / (low + 0.05);
}

export function hexToOklch(hex: string): Oklch {
  const [r, g, b] = toRgb(hex).map(toLinear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(x, y),
    h: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360,
  };
}

function oklchToLinear({ l, c, h }: Oklch): Rgb {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.7076147010 * z,
  ];
}

/** Screens can't show every OKLCH colour. This gives up colourfulness, never lightness or hue. */
export function oklchToHex(color: Oklch): string {
  const fits = (c: number) => oklchToLinear({ ...color, c }).every((v) => v >= -0.0005 && v <= 1.0005);
  let c = color.c;
  if (!fits(c)) {
    let low = 0;
    for (let i = 0; i < 16; i++) {
      const middle = (low + c) / 2;
      if (fits(middle)) low = middle;
      else c = middle;
    }
    c = low;
  }
  return toHex(oklchToLinear({ ...color, c }).map((v) => fromLinear(clamp(v))) as Rgb);
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const channel = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * clamp(Math.min(k, 4 - k));
  };
  return toHex([channel(5), channel(3), channel(1)]);
}

export function hexToHsv(hex: string): Hsv {
  const [r, g, b] = toRgb(hex);
  const v = Math.max(r, g, b);
  const range = v - Math.min(r, g, b);
  const h = range === 0 ? 0 : v === r ? ((g - b) / range) % 6 : v === g ? (b - r) / range + 2 : (r - g) / range + 4;
  return { h: (h * 60 + 360) % 360, s: v === 0 ? 0 : range / v, v };
}

/** Mid-tones, hue and colourfulness kept, moved just far enough to reach `ratio` on every background. */
export function readableOn(hex: string, backgrounds: string[], ratio: number, towards: 'lighter' | 'darker'): string {
  const passes = (candidate: string) => backgrounds.every((b) => contrast(candidate, b) >= ratio);
  if (passes(hex)) return hex;
  const color = hexToOklch(hex);
  let failing = color.l;
  let passing = towards === 'lighter' ? 1 : 0;
  for (let i = 0; i < 16; i++) {
    const l = (failing + passing) / 2;
    if (passes(oklchToHex({ ...color, l }))) passing = l;
    else failing = l;
  }
  return oklchToHex({ ...color, l: passing });
}
