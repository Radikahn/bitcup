import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Account, Link } from '@/api/models';
import { Text } from './text';

const HUES = ['#8A4B2A', '#3F6B52', '#5A5296', '#8C3F5D', '#2F6779', '#76601F'];

const DECORATIVE = { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' } as const;

/**
 * Profile picture with initials as fallback. Pass null for deleted accounts.
 * Decorative, like Icon: write the name beside it, or VoiceOver says it twice.
 */
export function Avatar({ account, size = 32 }: { account: Pick<Account, 'display_name' | 'links'> | null | undefined; size?: number }) {
  const [failed, setFailed] = useState(false);
  const name = account?.display_name ?? 'Former user';
  const uri = (account?.links?.avatar as Link | undefined)?.href;
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (uri && !failed) {
    return <Image source={uri} style={box} onError={() => setFailed(true)} transition={100} {...DECORATIVE} />;
  }
  const initials = name
    .split(/\s+/)
    .map((part) => part[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();
  const hue = HUES[[...name].reduce((sum, c) => sum + c.charCodeAt(0), 0) % HUES.length];
  return (
    <View style={[box, styles.initials, { backgroundColor: hue }]} {...DECORATIVE}>
      <Text allowFontScaling={false} style={{ color: '#FFFFFF', fontSize: size * 0.4, lineHeight: size * 0.55, fontWeight: '600' }}>
        {initials}
      </Text>
    </View>
  );
}
const styles = StyleSheet.create({ initials: { alignItems: 'center', justifyContent: 'center' } });
