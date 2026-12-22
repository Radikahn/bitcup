import { Stack } from 'expo-router';

import { ApiTokenForm } from '@/features/accounts/api-token-form';
import { Screen } from '@/ui';

export default function SignInToken() {
  return (
    <Screen>
      <Stack.Screen options={{ headerShown: true, title: 'API token', headerBackButtonDisplayMode: 'minimal', animation: 'default' }} />
      <ApiTokenForm />
    </Screen>
  );
}
