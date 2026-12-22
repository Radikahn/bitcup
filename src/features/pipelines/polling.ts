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

/** Bitbucket allows about 1,000 requests an hour, so watching a long build has to get cheaper. */
const SLOW_AFTER = 2 * 60_000;
const SLOWER = 3;

/** How often to refresh a paged list. Every loaded page is asked for again, so more pages means less often. */
export const listInterval = ({ data }: { data?: unknown[] }) => 5000 * Math.max(1, data?.length ?? 1);

/**
 * Calls `refresh` every `ms` while there is something to wait for and someone is looking, and less
 * often once that has gone on for a while. Coming back to the screen refreshes once, whatever
 * happened in between.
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
    const since = Date.now();
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      timer = setTimeout(
        () => {
          void tick();
          next();
        },
        Date.now() - since < SLOW_AFTER ? ms : ms * SLOWER,
      );
    };
    next();
    return () => clearTimeout(timer);
  }, [active, waiting, ms]);
}
