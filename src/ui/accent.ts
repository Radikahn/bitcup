import { Storage } from 'expo-sqlite/kv-store';
import { createContext, useContext, useSyncExternalStore } from 'react';

import { parseHex } from './color';

export const DEFAULT_ACCENT = '#0B7F86';
const KEY = 'accent';

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
// Every piece of text asks for this on every render, so storage is read once.
let current: string | undefined;
const read = () => (current ??= parseHex(Storage.getItemSync(KEY) ?? '') ?? DEFAULT_ACCENT);

/** Recolours the app and is remembered on this device. */
export function setAccent(hex: string) {
  const next = parseHex(hex);
  if (!next || next === read()) return;
  current = next;
  Storage.setItemSync(KEY, next);
  listeners.forEach((notify) => notify());
}

/** Shows everything inside it in another accent, to try one before choosing it. */
export const AccentPreview = createContext<string | null>(null);

export function useAccent(): string {
  const saved = useSyncExternalStore(subscribe, read);
  return useContext(AccentPreview) ?? saved;
}
