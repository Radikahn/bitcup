import { Storage } from 'expo-sqlite/kv-store';
import { useState } from 'react';
import { Appearance } from 'react-native';

const KEY = 'appearance';
const CHOICES = ['auto', 'light', 'dark'] as const;
export type AppearanceChoice = (typeof CHOICES)[number];

const stored = (): AppearanceChoice => CHOICES.find((choice) => choice === Storage.getItemSync(KEY)) ?? 'auto';

/**
 * Overriding the scheme for the whole app is enough: `useColorScheme`, and so `useColors`, reports the
 * override, and native bars, menus, alerts and the keyboard follow it too. Call before the first render.
 */
export function applyStoredAppearance() {
  const choice = stored();
  if (choice !== 'auto') Appearance.setColorScheme(choice);
}

export function useAppearance() {
  const [choice, setChoice] = useState(stored);
  return {
    choice,
    choose: (next: AppearanceChoice) => {
      Storage.setItemSync(KEY, next);
      Appearance.setColorScheme(next);
      setChoice(next);
    },
  };
}
