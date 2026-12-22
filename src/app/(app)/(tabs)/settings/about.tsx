import { StyleSheet, View } from 'react-native';

import { legalRows } from '@/features/accounts/legal-rows';
import { appInfo } from '@/lib/app-info';
import { Row, Screen, Section, space, Text } from '@/ui';

export default function About() {
  return (
    <Screen>
      <View style={styles.intro}>
        <Text variant="title" accessibilityRole="header">
          {appInfo.name}
        </Text>
        <Text color="textMuted">Version {appInfo.version}</Text>
        <Text>{appInfo.independence}</Text>
      </View>
      <Section>
        {legalRows()}
        <Row leading="file" title="Open-source licences" href="/settings/licences" />
      </Section>
    </Screen>
  );
}
const styles = StyleSheet.create({ intro: { gap: space.sm } });
