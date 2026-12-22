import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { View } from 'react-native';

const ATTEMPTS = [50, 120, 250, 500];

/**
 * How much of the top of a scroll view is covered by a translucent navigation bar. The system
 * insets the content by that much but doesn't report it, and things pinned over the list have to
 * clear it too. Before any scrolling, the first thing in the content sits exactly that far down.
 */
export function useTopInset() {
  const frame = useRef<ComponentRef<typeof View>>(null);
  const probe = useRef<ComponentRef<typeof View>>(null);
  const [inset, setInset] = useState<number>();
  useEffect(() => {
    // The inset arrives with a native layout pass, up to a few hundred milliseconds into a push.
    const timers = ATTEMPTS.map((delay, i) =>
      setTimeout(() => {
        frame.current?.measureInWindow((_x, top) => {
          probe.current?.measureInWindow((_px, y) => {
            const found = Math.max(0, Math.round(y - top));
            // Once the reader scrolls, the content moves up, so only a larger value is news.
            if (found > 0 || i === ATTEMPTS.length - 1) setInset((known) => Math.max(known ?? 0, found));
          });
        });
      }, delay),
    );
    return () => timers.forEach(clearTimeout);
  }, []);
  return { frame, inset, marker: <View ref={probe} collapsable={false} /> };
}
