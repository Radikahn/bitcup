import { useColorScheme } from 'react-native';

import type { TokenKind } from './tokenizer';

/**
 * Every colour meets WCAG AA (4.5:1) on `surface`, and on all four diff backgrounds;
 * palette-test.ts checks that.
 */
export const syntax: Record<'light' | 'dark', Record<TokenKind, string>> = {
  light: {
    comment: '#59544D',
    string: '#1C5E33',
    number: '#0B5A7A',
    keyword: '#8A2C5E',
    type: '#6B4700',
    function: '#3F3DA0',
    tag: '#8F3208',
    attribute: '#0A5C5C',
  },
  dark: {
    comment: '#C4BEB6',
    string: '#8EDCA6',
    number: '#8CCBEA',
    keyword: '#F2A5C8',
    type: '#EBC977',
    function: '#C0BEFA',
    tag: '#F9B58C',
    attribute: '#86D6D0',
  },
};
export const useSyntaxColors = () => syntax[useColorScheme() === 'dark' ? 'dark' : 'light'];
