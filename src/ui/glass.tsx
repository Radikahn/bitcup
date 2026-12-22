import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect';
import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';

import { radius, useColors } from './theme';

/** Android and older iOS get a flat pane in the same colours. Early iOS 26 lacks the API behind the look. */
const available = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();

interface GlassProps extends Pick<ViewProps, 'onLayout' | 'pointerEvents'> {
  children?: ReactNode;
  /** Fills the glass with a colour, for the one thing on screen that matters most. */
  tint?: string;
  /** Glass that gives and lights up under a finger. For controls only. */
  interactive?: boolean;
  style?: StyleProp<ViewStyle>;
}
/**
 * The material every control, card and floating bar is made of. Screens behind it are one flat
 * colour, so it is the glass that shows what sits on top of what.
 *
 * Never fade it or a parent with `opacity`: iOS stops drawing the effect. Dim its content instead.
 */
export function Glass({ children, tint, interactive = false, style, ...props }: GlassProps) {
  const colors = useColors();
  if (!available) {
    return (
      <View {...props} style={[styles.shape, styles.pane, { backgroundColor: tint ?? colors.pane, borderColor: tint ?? colors.rim }, style]}>
        {children}
      </View>
    );
  }
  return (
    <GlassView
      {...props}
      // iOS builds an interactive effect once; changing it later leaves the old one behind.
      key={interactive ? 'interactive' : 'still'}
      isInteractive={interactive}
      tintColor={tint}
      style={[styles.shape, style]}>
      {children}
    </GlassView>
  );
}

const styles = StyleSheet.create({
  shape: { borderRadius: radius.lg, borderCurve: 'continuous' },
  pane: { borderWidth: StyleSheet.hairlineWidth },
});
