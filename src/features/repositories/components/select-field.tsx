import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Icon, radius, Row, Screen, Section, space, Text, TextField, useColors } from '@/ui';
import { Sheet } from './sheet';

export interface Option {
  value: string;
  label: string;
  detail?: string;
}

/** A form field that picks one of many options from a sheet. */
export function SelectField({
  label,
  value,
  options,
  onChange,
  placeholder = 'Choose',
}: {
  label: string;
  value: string | undefined;
  options: Option[];
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const selected = options.find((o) => o.value === value);
  const shown = options.filter((o) => `${o.label} ${o.value}`.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <View style={styles.field}>
      <Text variant="caption" color="textMuted">
        {label}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${selected?.label ?? placeholder}`}
        onPress={() => {
          setSearch('');
          setOpen(true);
        }}
        style={[styles.box, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={styles.flex} color={selected ? 'text' : 'textMuted'}>
          {selected?.label ?? placeholder}
        </Text>
        <Icon name="chevron" size={13} />
      </Pressable>
      <Sheet visible={open} title={label} onClose={() => setOpen(false)}>
        <Screen>
          {options.length > 8 ? <TextField label="Search" value={search} onChangeText={setSearch} autoCorrect={false} /> : null}
          <Section>
            {shown.map((option) => (
              <Row
                key={option.value}
                title={option.label}
                subtitle={option.detail}
                trailing={option.value === value ? <Icon name="check" color="accent" /> : undefined}
                accessibilityLabel={option.value === value ? `${option.label}, selected` : option.label}
                onPress={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
              />
            ))}
          </Section>
        </Screen>
      </Sheet>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  field: { gap: space.xs },
  box: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    borderWidth: 1,
    borderRadius: radius.md,
    borderCurve: 'continuous',
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
  },
});
