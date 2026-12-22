import { Stack } from 'expo-router';

import { stackOptions } from '@/ui';

export const unstable_settings = { anchor: '(tabs)' };

/**
 * One flat stack for everything behind sign-in. Detail screens push over the tabs, and need
 * no entry here: each sets its own title with <Stack.Screen options={{ title }} />.
 * Don't add nested _layout stacks for details; they lose the native back button.
 */
export default function AppLayout() {
  return (
    <Stack screenOptions={stackOptions}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Home' }} />
      {/* Presentation has to be known before a screen opens, so sheets are listed here. */}
      <Stack.Screen name="repo/[workspace]/[repo]/pull-requests/new" options={{ presentation: 'modal' }} />
      <Stack.Screen name="repo/[workspace]/[repo]/pull-requests/[id]/edit" options={{ presentation: 'modal' }} />
      <Stack.Screen name="repo/[workspace]/[repo]/pull-requests/[id]/merge" options={{ presentation: 'modal' }} />
    </Stack>
  );
}
