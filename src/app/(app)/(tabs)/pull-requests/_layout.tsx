import { Stack } from 'expo-router';

import { tabStackOptions } from '@/ui';

export default function Layout() {
  return (
    <Stack screenOptions={tabStackOptions}>
      <Stack.Screen name="index" options={{ title: 'Pull requests' }} />
    </Stack>
  );
}
