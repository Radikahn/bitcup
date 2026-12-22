import { FlashList } from '@shopify/flash-list';

import licences from '@/features/accounts/licences.json';
import { Row, Separator, useColors } from '@/ui';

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
        <Row
          title={item.name}
          subtitle={[item.version, item.license].filter(Boolean).join(' · ')}
          href={{ pathname: '/settings/licence', params: { name: item.name } }}
        />
      )}
    />
  );
}
