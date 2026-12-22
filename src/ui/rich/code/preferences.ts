import { Storage } from 'expo-sqlite/kv-store';
import { useSyncExternalStore } from 'react';

const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** A display choice that applies to all code and is remembered on this device. */
function useToggle(name: string, fallback: boolean): [boolean, () => void] {
  const key = `code.${name}`;
  const stored = useSyncExternalStore(subscribe, () => Storage.getItemSync(key));
  const value = stored === null ? fallback : stored === '1';
  return [
    value,
    () => {
      Storage.setItemSync(key, value ? '0' : '1');
      listeners.forEach((notify) => notify());
    },
  ];
}

/**
 * Wrapping is the default: on a phone it shows every character without sideways scrolling.
 * Turning it off keeps indentation intact and scrolls a whole file sideways.
 */
export const useWrapLines = () => useToggle('wrap', true);
export const useSideBySide = () => useToggle('side-by-side', false);
