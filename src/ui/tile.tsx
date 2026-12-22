import { Link, type Href } from 'expo-router';
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { Glass } from './glass';
import { Icon, type IconName } from './icon';
import { Row, Section } from './list';
import { Text } from './text';
import { space } from './theme';

export interface TileProps {
  icon: IconName;
  title: string;
  /** A count shown large, for tiles that answer a question as well as lead somewhere. */
  value?: string;
  href: Href;
}
/** The main ways on from a screen, side by side. Lists of lesser links stay as rows. */
export function Tiles({ tiles, columns = 3 }: { tiles: TileProps[]; columns?: 2 | 3 }) {
  // Words break in a third of a phone at the accessibility text sizes, so the tiles become rows.
  if (useWindowDimensions().fontScale > 1.5) {
    return (
      <Section>
        {tiles.map(({ icon, title, value, href }) => (
          <Row key={title} leading={icon} title={title} trailing={value} href={href} accessibilityLabel={spoken(title, value)} />
        ))}
      </Section>
    );
  }
  return (
    <View style={styles.grid}>
      {tiles.map(({ icon, title, value, href }) => (
        <View key={title} style={columns === 2 ? styles.half : styles.third}>
          <Link href={href} asChild>
            <Pressable accessibilityRole="link" accessibilityLabel={spoken(title, value)}>
              <Glass interactive style={styles.tile}>
                <View style={styles.top}>
                  <Icon name={icon} color="accent" size={24} />
                  {value === undefined ? null : (
                    <Text variant="display" maxFontSizeMultiplier={1.3}>
                      {value}
                    </Text>
                  )}
                </View>
                <Text variant="caption" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={styles.title}>
                  {title}
                </Text>
              </Glass>
            </Pressable>
          </Link>
        </View>
      ))}
    </View>
  );
}
const spoken = (title: string, value?: string) => (value === undefined ? title : `${title}, ${value}`);

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md },
  // Grows to fill the row; the basis only decides how many fit.
  third: { flexGrow: 1, flexBasis: '29%' },
  half: { flexGrow: 1, flexBasis: '45%' },
  tile: { minHeight: 96, justifyContent: 'space-between', gap: space.sm, padding: 14 },
  title: { fontWeight: '600' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 34 },
});
