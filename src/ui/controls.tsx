import * as Haptics from 'expo-haptics';
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Switch, TextInput, type TextInputProps, useWindowDimensions, View } from 'react-native';

import { errorMessage } from '@/api/errors';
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
  const look: Record<NonNullable<ButtonProps['kind']>, { bg: string; fg: ColorToken }> = {
    primary: { bg: colors.accent, fg: 'onAccent' },
    secondary: { bg: colors.surfaceRaised, fg: 'text' },
    danger: { bg: colors.dangerSoft, fg: 'danger' },
    plain: { bg: 'transparent', fg: 'accent' },
  };
  const { bg, fg } = look[kind];
  const inactive = disabled || loading;
  // At the accessibility text sizes the icon's room decides whether a long word breaks in two.
  const roomForIcon = useWindowDimensions().fontScale <= 1.5;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: bg, opacity: disabled ? 0.45 : pressed ? 0.75 : 1 }]}>
      {loading ? <ActivityIndicator color={colors[fg]} /> : icon && roomForIcon ? <Icon name={icon} color={fg} size={18} /> : null}
      <Text variant="label" color={fg} style={styles.buttonText}>
        {title}
      </Text>
    </Pressable>
  );
}

export function IconButton({ icon, label, onPress, color = 'accent' }: { icon: IconName; label: string; onPress: () => void; color?: ColorToken }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, { opacity: pressed ? 0.5 : 1 }]}>
      <Icon name={icon} color={color} size={22} />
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
      <TextInput
        accessibilityLabel={label}
        accessibilityHint={error ?? hint}
        placeholderTextColor={colors.textMuted}
        multiline={multiline}
        {...props}
        // Fields that turn off correction hold code, names or paths, where smart punctuation does harm.
        onChangeText={autoCorrect === false && value !== undefined ? (text) => onChangeText?.(straighten(value, text)) : onChangeText}
        onFocus={(e) => (setFocused(true), props.onFocus?.(e))}
        onBlur={(e) => (setFocused(false), props.onBlur?.(e))}
        style={[
          styles.input,
          multiline && styles.multiline,
          {
            color: colors.text,
            backgroundColor: colors.surface,
            borderColor: error ? colors.danger : focused ? colors.accent : colors.border,
          },
          style,
        ]}
      />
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
      <Switch accessibilityLabel={label} value={value} onValueChange={onValueChange} disabled={disabled} trackColor={{ true: colors.accent }} style={styles.switch} />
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
            hitSlop={{ top: 6, bottom: 6 }}
            onPress={() => {
              void Haptics.selectionAsync();
              onChange(option.value);
            }}
            style={[styles.chip, { backgroundColor: selected ? colors.accent : colors.surfaceRaised }]}>
            <Text variant="caption" color={selected ? 'onAccent' : 'text'} style={styles.chipText}>
              {option.label}
            </Text>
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
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
  buttonText: { fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  iconButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  field: { gap: space.xs },
  input: { minHeight: 46, fontSize: 16, borderWidth: 1, borderRadius: radius.md, borderCurve: 'continuous', paddingHorizontal: space.md, paddingVertical: space.sm },
  multiline: { minHeight: 120, textAlignVertical: 'top', paddingTop: space.md },
  switchField: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 },
  switch: { alignSelf: 'center' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { paddingHorizontal: space.md, paddingVertical: 7, borderRadius: radius.full },
  chipText: { fontWeight: '600' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.full },
});
