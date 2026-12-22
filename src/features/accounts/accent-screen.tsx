import * as Haptics from 'expo-haptics';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { AccentPreview, Button, DEFAULT_ACCENT, Icon, Pill, radius, Row, Screen, Section, setAccent, space, TextField, useAccent, useColors } from '@/ui';
import { hexToHsv, hsvToHex, parseHex, type Hsv } from '@/ui/color';
import { BrightnessSlider, ColorWheel } from './color-wheel';

const PRESETS = [
  { name: 'Lagoon', hex: DEFAULT_ACCENT },
  { name: 'Fern', hex: '#2F8F46' },
  { name: 'Marigold', hex: '#FFB000' },
  { name: 'Coral', hex: '#FF5A36' },
  { name: 'Raspberry', hex: '#D81E5B' },
  { name: 'Orchid', hex: '#B14CE0' },
  { name: 'Indigo', hex: '#5B5BEA' },
  { name: 'Graphite', hex: '#5C6166' },
];

/** Picks the colour the whole app is built from. This screen follows the finger; the rest changes when it lifts. */
export function AccentScreen() {
  const saved = useAccent();
  // Hue and saturation can't be read back from black or grey, so the picker keeps its own copy.
  const [color, setColor] = useState<Hsv>(() => hexToHsv(saved));
  const [typed, setTyped] = useState<string>();
  const hex = hsvToHex(color);

  const commit = (next: Hsv) => {
    setColor(next);
    setTyped(undefined);
    setAccent(hsvToHex(next));
  };
  const pick = (next: string) => {
    void Haptics.selectionAsync();
    commit(hexToHsv(next));
  };
  return (
    <AccentPreview value={hex}>
      <GestureHandlerRootView style={styles.fill}>
        <Screen>
          <Sample />
          <ColorWheel value={color} onChange={setColor} onCommit={commit} />
          <BrightnessSlider value={color} onChange={setColor} onCommit={commit} />
          <Section title="Suggestions">
            <View accessibilityRole="radiogroup" accessibilityLabel="Suggestions" style={styles.presets}>
              {PRESETS.map((preset) => (
                <Swatch key={preset.hex} {...preset} selected={preset.hex === hex} onPress={() => pick(preset.hex)} />
              ))}
            </View>
          </Section>
          <TextField
            label="Hex code"
            value={typed ?? hex}
            onChangeText={(text) => {
              setTyped(text);
              const next = parseHex(text);
              // Three digits are a whole code, but also the start of a longer one.
              if (next && text.replace('#', '').trim().length === 6) {
                setColor(hexToHsv(next));
                setAccent(next);
              }
            }}
            onBlur={() => {
              const next = typed && parseHex(typed);
              if (next) commit(hexToHsv(next));
              else setTyped(undefined);
            }}
            hint="Text and icons shift lighter or darker when a colour would be hard to read."
            autoCapitalize="characters"
            autoCorrect={false}
            autoComplete="off"
            maxLength={7}
          />
          {hex === DEFAULT_ACCENT ? null : <Button kind="secondary" icon="refresh" title="Reset to Lagoon" onPress={() => pick(DEFAULT_ACCENT)} />}
        </Screen>
      </GestureHandlerRootView>
    </AccentPreview>
  );
}

/** Real controls in the colour being tried. Only for looking at, so VoiceOver skips it. */
function Sample() {
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Section>
        <Row leading="pullRequest" title="Redeem gift cards at checkout" subtitle="storefront-web #7">
          <View style={styles.pills}>
            <Pill label="In review" tone="accent" icon="comment" />
            <Pill label="Passed" tone="success" icon="check" />
          </View>
        </Row>
        <View style={styles.buttons}>
          <Button icon="approve" title="Approve" onPress={() => {}} />
          <Button kind="secondary" icon="merge" title="Merge" onPress={() => {}} />
        </View>
      </Section>
    </View>
  );
}

function Swatch({ name, hex, selected, onPress }: { name: string; hex: string; selected: boolean; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable accessibilityRole="radio" accessibilityLabel={name} accessibilityState={{ checked: selected }} onPress={onPress} style={[styles.swatch, { borderColor: selected ? colors.accent : 'transparent' }]}>
      <View style={[styles.fillColor, { backgroundColor: hex }]}>{selected ? <Icon name="check" size={16} color="onAccent" /> : null}</View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  pills: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, paddingTop: space.xs },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, padding: space.lg, paddingTop: space.md },
  presets: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space.sm, padding: space.md },
  swatch: { width: '23%', minHeight: 48, padding: 3, borderWidth: 2, borderRadius: radius.md + 2, borderCurve: 'continuous' },
  fillColor: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: radius.md - 3, borderCurve: 'continuous' },
});
