import { useIsFocused } from 'expo-router';
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

const subscribe = (onChange: () => void) => {
  const subscription = AppState.addEventListener('change', onChange);
  return () => subscription.remove();
};
const inForeground = () => AppState.currentState !== 'background' && AppState.currentState !== 'inactive';

/** True while this screen is focused and the app is in the foreground. */
export function useScreenActive(): boolean {
  const focused = useIsFocused();
  const foreground = useSyncExternalStore(subscribe, inForeground);
  return focused && foreground;
}

/**
 * Calls `refresh` every `ms` while there is something to wait for and someone is looking.
 * Coming back to the screen refreshes once, whatever happened in between.
 */
export function usePolling(waiting: boolean, refresh: () => unknown, ms = 5000) {
  const active = useScreenActive();
  const tick = useEffectEvent(refresh);
  const away = useRef(false);

  useEffect(() => {
    if (!active) {
      away.current = true;
      return;
    }
    if (away.current) {
      away.current = false;
      void tick();
    }
    if (!waiting) return;
    const timer = setInterval(() => void tick(), ms);
    return () => clearInterval(timer);
  }, [active, waiting, ms]);
}
