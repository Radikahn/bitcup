import type { Hsv } from '@/ui/color';

/** Each name covers hues up to its angle on the wheel. */
const HUES: [until: number, name: string][] = [
  [15, 'red'],
  [42, 'orange'],
  [68, 'yellow'],
  [160, 'green'],
  [190, 'teal'],
  [250, 'blue'],
  [290, 'purple'],
  [345, 'pink'],
  [360, 'red'],
];

/** Says a colour in words for VoiceOver, such as "Dark teal". */
export function describeColor({ h, s, v }: Hsv): string {
  if (v < 0.12) return 'Black';
  // The darker a colour is, the more saturation it takes to look like anything but grey.
  if (s * v < 0.08) return v > 0.95 ? 'White' : v > 0.6 ? 'Light grey' : v > 0.3 ? 'Grey' : 'Dark grey';
  const hue = HUES.find(([until]) => h <= until)![1];
  const shade = v < 0.55 ? 'Dark ' : s < 0.45 ? 'Pale ' : v > 0.85 && s > 0.8 ? 'Bright ' : '';
  const name = `${shade}${hue}`;
  return name[0].toUpperCase() + name.slice(1);
}
