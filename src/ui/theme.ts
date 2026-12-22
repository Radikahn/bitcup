import { useColorScheme } from 'react-native';

import { useAccent } from './accent';
import { paletteFor, type Scheme, type ThemeColors } from './palette';

export type { ColorToken, ThemeColors } from './palette';

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 16, lg: 26, full: 999 } as const;
/** Long text and forms stop growing here on iPad and unfolded iPhones. */
export const MAX_CONTENT_WIDTH = 720;

export const useScheme = (): Scheme => (useColorScheme() === 'dark' ? 'dark' : 'light');

/** The palette for the accent the user picked. Use these tokens, never raw hex, in screens. */
export function useColors(): ThemeColors {
  return paletteFor(useAccent(), useScheme());
}
