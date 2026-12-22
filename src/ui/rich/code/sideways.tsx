import type { ReactElement, ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView, usePanGesture } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, useAnimatedReaction, useAnimatedStyle, useSharedValue, withDecay, type SharedValue } from 'react-native-reanimated';

/**
 * Sideways scrolling for unwrapped code. Rows are virtualised, so there is no single wide view for
 * a native scroll view to move; instead every row of a file shares one offset, which keeps gutters
 * and headers in place and all lines of the file together.
 */
export interface Sideways {
  offsets: SharedValue<Record<string, number>>;
  /** Rows call this on touch, so the pan that may follow knows which file to move and how far. */
  touch: (file: string, overflow: number) => void;
}

export function useSideways(enabled: boolean): Sideways & { wrap: (list: ReactElement) => ReactElement } {
  const offsets = useSharedValue<Record<string, number>>({});
  const touched = useSharedValue({ file: '', overflow: 0 });
  const active = useSharedValue({ file: '', overflow: 0 });
  const position = useSharedValue(0);
  const start = useSharedValue(0);

  useAnimatedReaction(
    () => position.get(),
    (x) => {
      const { file } = active.get();
      if (file && offsets.get()[file] !== x) offsets.set({ ...offsets.get(), [file]: x });
    },
  );
  const pan = usePanGesture({
    enabled,
    // Clearly horizontal drags only: everything else belongs to the list.
    activeOffsetX: [-12, 12],
    failOffsetY: [-10, 10],
    // Leaves the edge to the system's back swipe.
    hitSlop: { left: -24 },
    onActivate: () => {
      'worklet';
      cancelAnimation(position);
      active.set(touched.get());
      const x = offsets.get()[active.get().file] ?? 0;
      start.set(x);
      position.set(x);
    },
    onUpdate: (event) => {
      'worklet';
      position.set(Math.min(active.get().overflow, Math.max(0, start.get() - event.translationX)));
    },
    onDeactivate: (event) => {
      'worklet';
      position.set(withDecay({ velocity: -event.velocityX, clamp: [0, active.get().overflow] }));
    },
  });

  return {
    offsets,
    touch: (file, overflow) => touched.set({ file, overflow: Math.max(0, overflow) }),
    // Always in place, even when off: adding it later would remount the list and lose the reader's spot.
    wrap: (list) => (
      <GestureHandlerRootView>
        <GestureDetector gesture={pan}>
          <View collapsable={false} style={styles.fill}>
            {list}
          </View>
        </GestureDetector>
      </GestureHandlerRootView>
    ),
  };
}

/** Moves with its file. */
export function Slide({ offsets, file, children }: { offsets: Sideways['offsets']; file: string; children: ReactNode }) {
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: -(offsets.get()[file] ?? 0) }] }));
  return (
    <View style={styles.clip}>
      <Animated.View style={[styles.wide, style]}>{children}</Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  clip: { flex: 1, overflow: 'hidden', flexDirection: 'row' },
  // Absolute width would need measuring; a very wide row lets text take its natural size.
  wide: { width: 100_000, flexDirection: 'row' },
});
