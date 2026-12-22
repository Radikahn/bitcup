import { router, Stack } from 'expo-router';

import { EmptyState, Screen } from '@/ui';

/** For links from outside the app. Expo Router's own version offers its list of screens. */
export default function NotFound() {
  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: 'Not found', headerBackTitle: 'Home', headerBackButtonDisplayMode: 'minimal' }} />
      <EmptyState icon="link" title="Not found" message="BitCup can’t open this link." action={{ title: 'Go to Home', onPress: () => router.replace('/') }} />
    </Screen>
  );
}
