import { useColorScheme } from 'react-native';

/**
 * BitCup's palette: neutral surfaces with a terracotta accent. Every text colour
 * meets WCAG AA on `background` and `surface`. Use tokens, never raw hex, in screens.
 */
const light = {
  background: '#F6F5F3', // behind grouped content
  surface: '#FFFFFF', // rows, cards
  surfaceRaised: '#ECEAE6', // chips, inputs, pressed rows
  border: '#DEDBD5',
  text: '#1B1917',
  textMuted: '#625D56',
  accent: '#A8420C',
  onAccent: '#FFFFFF',
  accentSoft: '#FBE9DE',
  success: '#1A7A3C',
  successSoft: '#DDF3E3',
  danger: '#BE2A2A',
  dangerSoft: '#FBE3E1',
  warning: '#8A5A00',
  warningSoft: '#FBEFCF',
  info: '#4F4DB8',
  infoSoft: '#E7E7FA',
  diffAdd: '#E2F6E7',
  diffAddStrong: '#B4E6C1',
  diffRemove: '#FCE8E6',
  diffRemoveStrong: '#F6C2BD',
};
export type ThemeColors = typeof light;
export type ColorToken = keyof ThemeColors;

const dark: ThemeColors = {
  background: '#0F0E0D',
  surface: '#1B1917',
  surfaceRaised: '#2A2724',
  border: '#36322E',
  text: '#F3F0EC',
  textMuted: '#A8A199',
  accent: '#F59A62',
  onAccent: '#231004',
  accentSoft: '#3A2114',
  success: '#5FCB83',
  successSoft: '#12301D',
  danger: '#F58A82',
  dangerSoft: '#3B1716',
  warning: '#E9B949',
  warningSoft: '#33270B',
  info: '#A5A3F5',
  infoSoft: '#23224A',
  diffAdd: '#10291A',
  diffAddStrong: '#1F5434',
  diffRemove: '#331716',
  diffRemoveStrong: '#6B2A27',
};

export const palettes = { light, dark };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 6, md: 10, lg: 16, full: 999 } as const;
/** Long text and forms stop growing here on iPad and unfolded iPhones. */
export const MAX_CONTENT_WIDTH = 720;

export function useColors(): ThemeColors {
  return useColorScheme() === 'dark' ? dark : light;
}
