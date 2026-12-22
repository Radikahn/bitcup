import { FlashList } from '@shopify/flash-list';
import { StyleSheet, View } from 'react-native';

import licences from '@/features/accounts/licences.json';
import { MAX_CONTENT_WIDTH, Row, Separator, useColors } from '@/ui';

/** Regenerate the data with `bun scripts/licences.ts`. */
export default function Licences() {
  const colors = useColors();
  return (
    <FlashList
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: colors.background }}
      data={licences.packages}
      keyExtractor={(item) => item.name}
      ItemSeparatorComponent={() => (
        <View style={styles.column}>
          <Separator />
        </View>
      )}
      renderItem={({ item }) => (
        <View style={styles.column}>
          <Row
            title={item.name}
            subtitle={[item.version, item.license].filter(Boolean).join(' · ')}
            href={{ pathname: '/settings/licence', params: { name: item.name } }}
          />
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({ column: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' } });
