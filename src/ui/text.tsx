import { Platform, Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';

import { useColors, type ColorToken } from './theme';

const variants = {
  display: { fontSize: 30, lineHeight: 36, fontWeight: '700', letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  title: { fontSize: 26, lineHeight: 32, fontWeight: '700', letterSpacing: -0.4 },
  heading: { fontSize: 19, lineHeight: 24, fontWeight: '700', letterSpacing: -0.2 },
  body: { fontSize: 16, lineHeight: 22 },
  label: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  caption: { fontSize: 13, lineHeight: 18 },
  mono: { fontSize: 13, lineHeight: 18, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
} satisfies Record<string, TextStyle>;

/** Already large, so at the biggest text sizes growing as far as body text would split long words across lines. */
const growth: Partial<Record<keyof typeof variants, number>> = { display: 1.7, title: 1.9, heading: 2.5 };

export interface TextProps extends RNTextProps {
  variant?: keyof typeof variants;
  color?: ColorToken;
}

/** All text goes through here, so it follows Dynamic Type and the theme. */
export function Text({ variant = 'body', color = 'text', style, ...props }: TextProps) {
  const colors = useColors();
  return <RNText maxFontSizeMultiplier={growth[variant]} {...props} style={[variants[variant], { color: colors[color] }, style]} />;
}
