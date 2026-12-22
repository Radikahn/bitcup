import * as Haptics from 'expo-haptics';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Switch, TextInput, type TextInputProps, useWindowDimensions, View } from 'react-native';

import { errorMessage } from '@/api/errors';
import { Glass } from './glass';
import { Icon, type IconName } from './icon';
import { straighten } from './smart-punctuation';
import { Text } from './text';
import { radius, space, useColors, type ColorToken } from './theme';

interface ButtonProps {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger' | 'plain';
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
}
export function Button({ title, onPress, kind = 'primary', icon, loading, disabled, accessibilityHint }: ButtonProps) {
  const colors = useColors();
  const look: Record<NonNullable<ButtonProps['kind']>, { tint?: string; fg: ColorToken }> = {
    primary: { tint: colors.accentFill, fg: 'onAccent' },
    secondary: { fg: 'text' },
    danger: { tint: colors.dangerSoft, fg: 'danger' },
    plain: { fg: 'accent' },
  };
  const { tint, fg } = look[kind];
  const inactive = disabled || loading;
  // At the accessibility text sizes the icon's room decides whether a long word breaks in two.
  const roomForIcon = useWindowDimensions().fontScale <= 1.5;
  const content = (pressed: boolean) => (
    // Glass can't be faded, so a disabled button fades its label and loses its tint.
    <View style={[styles.button, kind === 'plain' && styles.plain, { opacity: disabled ? 0.4 : pressed && kind === 'plain' ? 0.6 : 1 }]}>
      {loading ? <ActivityIndicator color={colors[fg]} /> : icon && roomForIcon ? <Icon name={icon} color={disabled ? 'text' : fg} size={18} /> : null}
      <Text variant="label" color={disabled ? 'text' : fg} style={styles.buttonText}>
        {title}
      </Text>
    </View>
  );
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPress={onPress}>
      {({ pressed }) =>
        kind === 'plain' ? (
          content(pressed)
        ) : (
          <Glass interactive={!inactive} tint={disabled ? undefined : tint} style={styles.capsule}>
            {content(pressed)}
          </Glass>
        )
      }
    </Pressable>
  );
}

interface IconButtonProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  color?: ColorToken;
  /** Puts it on its own disc of glass, for a button that floats instead of sitting in a row. */
  glass?: boolean;
}
export function IconButton({ icon, label, onPress, color = 'accent', glass }: IconButtonProps) {
  const symbol = <Icon name={icon} color={color} size={glass ? 18 : 22} />;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress}>
      {({ pressed }) =>
        glass ? (
          <Glass interactive style={[styles.iconButton, styles.capsule]}>
            {symbol}
          </Glass>
        ) : (
          <View style={[styles.iconButton, { opacity: pressed ? 0.5 : 1 }]}>{symbol}</View>
        )
      }
    </Pressable>
  );
}

interface TextFieldProps extends TextInputProps {
  label: string;
  /** Server or validation message, shown under the field. */
  error?: string;
  hint?: string;
}
export function TextField({ label, error, hint, style, multiline, ...props }: TextFieldProps) {
  const colors = useColors();
  const [focused, setFocused] = useState(false);
  const { value, autoCorrect, onChangeText } = props;
  return (
    <View style={styles.field}>
      <Text variant="caption" color="textMuted">
        {label}
      </Text>
      <Glass style={[styles.inputGlass, { borderColor: error ? colors.danger : focused ? colors.accent : 'transparent' }]}>
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          placeholderTextColor={colors.textMuted}
          selectionColor={colors.accent}
          multiline={multiline}
          {...props}
          // Fields that turn off correction hold code, names or paths, where smart punctuation does harm.
          onChangeText={autoCorrect === false && value !== undefined ? (text) => onChangeText?.(straighten(value, text)) : onChangeText}
          onFocus={(e) => (setFocused(true), props.onFocus?.(e))}
          onBlur={(e) => (setFocused(false), props.onBlur?.(e))}
          style={[styles.input, multiline && styles.multiline, { color: colors.text }, style]}
        />
      </Glass>
      {error || hint ? (
        <Text variant="caption" color={error ? 'danger' : 'textMuted'}>
          {error ?? hint}
        </Text>
      ) : null}
    </View>
  );
}

export function SwitchField({ label, hint, value, onValueChange, disabled }: { label: string; hint?: string; value: boolean; onValueChange: (v: boolean) => void; disabled?: boolean }) {
  const colors = useColors();
  return (
    <View style={styles.switchField}>
      <View style={styles.flex}>
        <Text>{label}</Text>
        {hint ? (
          <Text variant="caption" color="textMuted">
            {hint}
          </Text>
        ) : null}
      </View>
      {/* React Native pins a switch to the top of its row unless told otherwise. */}
      <Switch accessibilityLabel={label} value={value} onValueChange={onValueChange} disabled={disabled} trackColor={{ true: colors.accentTrack }} style={styles.switch} />
    </View>
  );
}

/** Horizontal single choice, for filters such as Open / Merged / Declined. */
export function ChipPicker<T extends string>({ options, value, onChange, label }: { options: { value: T; label: string }[]; value: T; onChange: (value: T) => void; label: string }) {
  const colors = useColors();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.chips}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            hitSlop={{ top: 4, bottom: 4 }}
            onPress={() => {
              void Haptics.selectionAsync();
              onChange(option.value);
            }}>
            <Glass interactive tint={selected ? colors.accentFill : undefined} style={styles.chip}>
              <Text variant="caption" color={selected ? 'onAccent' : 'text'} style={styles.chipText}>
                {option.label}
              </Text>
            </Glass>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Native confirmation. Required before anything that deletes, merges or can't be undone. */
export function confirm(options: { title: string; message?: string; action: string; destructive?: boolean }): Promise<boolean> {
  return new Promise((resolve) => {
    Alert.alert(
      options.title,
      options.message,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: options.action, style: options.destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** For failed actions. Failed loads use ErrorState instead. */
export function showError(title: string, error: unknown) {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
  Alert.alert(title, errorMessage(error));
}
export function hapticSuccess() {
  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
}

export function Pill({ label, tone = 'neutral', icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const colors = useColors();
  const { bg, fg } = tones[tone];
  return (
    <View style={[styles.pill, { backgroundColor: colors[bg] }]}>
      {icon ? <Icon name={icon} size={12} color={fg} /> : null}
      <Text variant="caption" color={fg} style={styles.chipText} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}
export type Tone = 'neutral' | 'accent' | 'success' | 'danger' | 'warning' | 'info';
const tones: Record<Tone, { bg: ColorToken; fg: ColorToken }> = {
  neutral: { bg: 'surfaceRaised', fg: 'textMuted' },
  accent: { bg: 'accentSoft', fg: 'accent' },
  success: { bg: 'successSoft', fg: 'success' },
  danger: { bg: 'dangerSoft', fg: 'danger' },
  warning: { bg: 'warningSoft', fg: 'warning' },
  info: { bg: 'infoSoft', fg: 'info' },
};

export function ButtonRow({ children }: { children: ReactNode }) {
  return <View style={styles.buttonRow}>{children}</View>;
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  button: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: space.sm,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  capsule: { borderRadius: radius.full },
  plain: { paddingHorizontal: space.md },
  buttonText: { fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  field: { gap: space.xs },
  inputGlass: { borderRadius: radius.md, borderWidth: 1.5 },
  input: { minHeight: 48, fontSize: 16, paddingHorizontal: space.lg, paddingVertical: space.sm },
  multiline: { minHeight: 120, textAlignVertical: 'top', paddingTop: space.md },
  switchField: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 },
  switch: { alignSelf: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { paddingHorizontal: 14, paddingVertical: 9, borderRadius: radius.full },
  chipText: { fontWeight: '600' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.full },
});
