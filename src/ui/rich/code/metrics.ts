import { Platform, useWindowDimensions } from 'react-native';

export const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });
/** Advance width of one character of Menlo or Droid Sans Mono, relative to the font size. */
const ADVANCE = 0.6021;
const BASE = 12;
/**
 * Code follows Dynamic Type up to twice its normal size. Beyond that a phone fits only a dozen
 * characters per line, which makes code harder to read, not easier.
 */
const MAX_SCALE = 2;

export interface CodeMetrics {
  fontSize: number;
  lineHeight: number;
  /** Width of one character. */
  advance: number;
  numberSize: number;
  /** Width of a column of line numbers up to `max`. */
  gutter: (max: number) => number;
}

/** Text is sized here rather than by the system so that gutters, code and scroll widths agree. */
export function useCodeMetrics(): CodeMetrics {
  const scale = Math.min(MAX_SCALE, Math.max(0.85, useWindowDimensions().fontScale));
  const fontSize = Math.round(BASE * scale * 2) / 2;
  const numberSize = Math.round(10 * Math.min(scale, 1.6) * 2) / 2;
  return {
    fontSize,
    numberSize,
    lineHeight: Math.ceil(fontSize * 1.5),
    advance: fontSize * ADVANCE,
    gutter: (max) => Math.ceil(String(Math.max(max, 10)).length * numberSize * ADVANCE) + 12,
  };
}
