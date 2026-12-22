import { Stack, useLocalSearchParams } from 'expo-router';

import licences from '@/features/accounts/licences.json';
import { EmptyState, Screen, Text } from '@/ui';

export default function Licence() {
  const { name } = useLocalSearchParams<{ name: string }>();
  const item = licences.packages.find((p) => p.name === name);
  if (!item) return <EmptyState title="Not found" message="BitCup doesn’t include this package." />;
  return (
    <Screen>
      <Stack.Screen options={{ title: item.name }} />
      <Text variant="mono" selectable>
        {licences.texts[item.text]}
      </Text>
    </Screen>
  );
}
