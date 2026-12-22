import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { StyleSheet, View, type AccessibilityActionEvent, type LayoutChangeEvent } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';

import { Glass, radius } from '@/ui';
import { hsvToHex, type Hsv } from '@/ui/color';
import { describeColor } from './describe-color';

const WHEEL = 272;
const RIM = 14;
const THUMB = 44;
const TRACK = 44;
/** VoiceOver moves in steps: a twenty-fourth of the wheel, a twentieth of the brightness. */
const HUE_STEP = 15;
const BRIGHTNESS_STEP = 0.05;

interface PickerProps {
  value: Hsv;
  /** Called for every move, so keep it cheap. */
  onChange: (value: Hsv) => void;
  /** Called once the finger lifts. */
  onCommit: (value: Hsv) => void;
}

/** Hue around, saturation outwards. */
export function ColorWheel({ value, onChange, onCommit }: PickerProps) {
  const middle = WHEEL / 2;
  const pan = useDrag(onChange, onCommit, (x, y) => {
    const dx = x - middle;
    const dy = y - middle;
    return { h: ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, s: Math.min(1, Math.hypot(dx, dy) / middle), v: value.v };
  });
  const angle = (value.h * Math.PI) / 180;
  const adjust = ({ nativeEvent }: AccessibilityActionEvent) => {
    const step = nativeEvent.actionName === 'increment' ? HUE_STEP : -HUE_STEP;
    // Turning the hue of a grey changes nothing, so give it some colour first.
    onCommit({ h: (value.h + step + 360) % 360, s: Math.max(value.s, 0.5), v: Math.max(value.v, 0.3) });
  };
  return (
    <Glass style={styles.rim}>
      <GestureDetector gesture={pan}>
        <View
          collapsable={false}
          accessible
          accessibilityRole="adjustable"
          accessibilityLabel="Colour wheel"
          accessibilityValue={{ text: describeColor(value) }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          onAccessibilityAction={adjust}
          style={styles.wheel}>
          <Image source={require('../../../assets/images/color-wheel.png')} style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, styles.shade, { opacity: 1 - value.v }]} />
          <Thumb color={hsvToHex(value)} x={middle + Math.cos(angle) * value.s * middle} y={middle + Math.sin(angle) * value.s * middle} />
        </View>
      </GestureDetector>
    </Glass>
  );
}

/** From black to the wheel's colour at its brightest. */
export function BrightnessSlider({ value, onChange, onCommit }: PickerProps) {
  const [width, setWidth] = useState(0);
  const travel = Math.max(1, width - TRACK);
  const pan = useDrag(onChange, onCommit, (x) => ({ ...value, v: Math.min(1, Math.max(0, (x - TRACK / 2) / travel)) }));
  const adjust = ({ nativeEvent }: AccessibilityActionEvent) => {
    const step = nativeEvent.actionName === 'increment' ? BRIGHTNESS_STEP : -BRIGHTNESS_STEP;
    onCommit({ ...value, v: Math.min(1, Math.max(0, value.v + step)) });
  };
  return (
    <GestureDetector gesture={pan}>
      <View
        collapsable={false}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Brightness"
        accessibilityValue={{ min: 0, max: 100, now: Math.round(value.v * 100) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={adjust}
        onLayout={(event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width)}
        style={[styles.track, { experimental_backgroundImage: `linear-gradient(to right, #000000, ${hsvToHex({ ...value, v: 1 })})` }]}>
        <Thumb color={hsvToHex(value)} x={TRACK / 2 + value.v * travel} y={TRACK / 2} />
      </View>
    </GestureDetector>
  );
}

/** Follows a finger from the moment it lands, so the page under it never scrolls instead. */
function useDrag(onChange: (value: Hsv) => void, onCommit: (value: Hsv) => void, at: (x: number, y: number) => Hsv) {
  const latest = useRef<Hsv>(null);
  const move = ({ x, y }: { x: number; y: number }) => {
    latest.current = at(x, y);
    onChange(latest.current);
  };
  return usePanGesture({
    runOnJS: true,
    minDistance: 0,
    maxPointers: 1,
    shouldCancelWhenOutside: false,
    onBegin: move,
    onUpdate: move,
    onFinalize: () => {
      if (latest.current) onCommit(latest.current);
      latest.current = null;
    },
  });
}

/** A lens of glass around the exact colour. */
function Thumb({ color, x, y }: { color: string; x: number; y: number }) {
  return (
    <View pointerEvents="none" style={[styles.thumb, { left: x - THUMB / 2, top: y - THUMB / 2 }]}>
      <Glass style={styles.lens}>
        <View style={[styles.dot, { backgroundColor: color }]} />
      </Glass>
    </View>
  );
}

const styles = StyleSheet.create({
  rim: { alignSelf: 'center', padding: RIM, borderRadius: radius.full },
  wheel: { width: WHEEL, height: WHEEL },
  shade: { backgroundColor: '#000000', borderRadius: radius.full },
  track: { height: TRACK, borderRadius: radius.full },
  thumb: { position: 'absolute', width: THUMB, height: THUMB },
  lens: { flex: 1, padding: 7, borderRadius: radius.full },
  dot: { flex: 1, borderRadius: radius.full, borderWidth: 3, borderColor: '#FFFFFF' },
});
