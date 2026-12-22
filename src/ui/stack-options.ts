/** For every native stack. Content melts away under the glass header instead of meeting a hard line. */
export const stackOptions = {
  headerBackButtonDisplayMode: 'minimal',
  headerShadowVisible: false,
  scrollEdgeEffects: { top: 'soft' },
} as const;

/** For the first screen of a tab. */
export const tabStackOptions = { ...stackOptions, headerLargeTitle: true } as const;
