import { FlashList } from '@shopify/flash-list';

import licences from '@/features/accounts/licences.json';
import { ListPane, PaneSeparator, Row, useColors } from '@/ui';

/** Regenerate the data with `bun scripts/licences.ts`. */
export default function Licences() {
  const colors = useColors();
  return (
    <FlashList
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: colors.background }}
      data={licences.packages}
      keyExtractor={(item) => item.name}
      ItemSeparatorComponent={PaneSeparator}
      renderItem={({ item, index }) => (
        <ListPane first={index === 0} last={index === licences.packages.length - 1}>
          <Row
            title={item.name}
            subtitle={[item.version, item.license].filter(Boolean).join(' · ')}
            href={{ pathname: '/settings/licence', params: { name: item.name } }}
          />
        </ListPane>
      )}
    />
  );
}
