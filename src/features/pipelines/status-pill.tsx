import { View } from 'react-native';

import { Icon, Pill, radius, useColors, type ColorToken, type Tone } from '@/ui';
import { describeStatus } from './status';
import type { State } from './types';

export function PipelineStatusPill({ state }: { state: State }) {
  const { label, tone, icon } = describeStatus(state);
  return <Pill label={label} tone={tone} icon={icon} />;
}

const toneColors: Record<Tone, [fg: ColorToken, bg: ColorToken]> = {
  neutral: ['textMuted', 'surfaceRaised'],
  accent: ['accent', 'accentSoft'],
  success: ['success', 'successSoft'],
  danger: ['danger', 'dangerSoft'],
  warning: ['warning', 'warningSoft'],
  info: ['info', 'infoSoft'],
};

/** Round status mark for the leading slot of a row. Decorative: the row says the status. */
export function StatusMark({ state }: { state: State }) {
  const colors = useColors();
  const { tone, icon } = describeStatus(state);
  const [fg, bg] = toneColors[tone];
  return (
    <View style={{ width: 32, height: 32, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center', backgroundColor: colors[bg] }}>
      <Icon name={icon} size={15} color={fg} />
    </View>
  );
}
