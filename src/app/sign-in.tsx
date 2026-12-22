import { StyleSheet, View } from 'react-native';

import { sessionStore } from '@/auth/session-store';
import { demoSession } from '@/mocks/demo';
import { Button, Screen, space, Text } from '@/ui';

export default function SignIn() {
  return (
    <Screen>
      <View style={styles.body}>
        <Text variant="title">BitCup</Text>
        <Button title="Try the demo" onPress={() => void sessionStore.signIn(demoSession())} />
      </View>
    </Screen>
  );
}
const styles = StyleSheet.create({ body: { gap: space.lg, paddingTop: 96 } });
