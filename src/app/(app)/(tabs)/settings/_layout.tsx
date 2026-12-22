import { Stack } from 'expo-router';

import { tabStackOptions } from '@/ui';

export const unstable_settings = { anchor: 'index' };

export default function Layout() {
  return (
    <Stack screenOptions={tabStackOptions}>
      <Stack.Screen name="index" options={{ title: 'Settings' }} />
      <Stack.Screen name="accent" options={{ title: 'Accent colour', headerLargeTitle: false }} />
      <Stack.Screen name="token" options={{ title: 'Token permissions', headerLargeTitle: false }} />
      <Stack.Screen name="about" options={{ title: 'About', headerLargeTitle: false }} />
      <Stack.Screen name="licences" options={{ title: 'Licences', headerLargeTitle: false }} />
      <Stack.Screen name="licence" options={{ title: 'Licence', headerLargeTitle: false }} />
    </Stack>
  );
}
