import { Platform, Text as RNText, type TextProps as RNTextProps, type TextStyle } from 'react-native';

import { useColors, type ColorToken } from './theme';

const variants = {
  title: { fontSize: 22, lineHeight: 28, fontWeight: '700' },
  heading: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 22 },
  label: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  caption: { fontSize: 13, lineHeight: 18 },
  mono: { fontSize: 13, lineHeight: 18, fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }) },
} satisfies Record<string, TextStyle>;

export interface TextProps extends RNTextProps {
  variant?: keyof typeof variants;
  color?: ColorToken;
}

/** All text goes through here, so it follows Dynamic Type and the theme. */
export function Text({ variant = 'body', color = 'text', style, ...props }: TextProps) {
  const colors = useColors();
  return <RNText {...props} style={[variants[variant], { color: colors[color] }, style]} />;
}
