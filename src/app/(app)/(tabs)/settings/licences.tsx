import { FlashList } from '@shopify/flash-list';
import { View } from 'react-native';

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
      ItemSeparatorComponent={Separator}
      renderItem={({ item }) => (
        <View style={{ width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' }}>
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
