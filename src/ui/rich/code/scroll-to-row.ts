import type { FlashListRef } from '@shopify/flash-list';

const MAX_PASSES = 8;

/**
 * Jumps to a row and keeps correcting until it stays put. The list guesses the height of rows it
 * hasn't drawn, and over thousands of wrapped lines one jump can miss by whole screens.
 * Returns a function that gives up.
 */
export function scrollToRow<T>(list: FlashListRef<T>, target: { index: number; viewPosition?: number; viewOffset?: number }): () => void {
  let cancelled = false;
  void (async () => {
    let previous: number | undefined;
    for (let pass = 0; pass < MAX_PASSES && !cancelled; pass++) {
      await list.scrollToIndex({ ...target, animated: false });
      await new Promise(requestAnimationFrame);
      const y = cancelled ? undefined : list.getLayout(target.index)?.y;
      if (y === undefined || y === previous) return;
      previous = y;
    }
  })();
  return () => {
    cancelled = true;
  };
}
