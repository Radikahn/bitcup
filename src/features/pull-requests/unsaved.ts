import { usePreventRemove } from 'expo-router';
import { useState } from 'react';

import { confirm } from '@/ui';

/**
 * Asks before closing a form with edits in it, however it's closed: a swipe down counts too.
 * Call the returned function before navigating away once the edits are saved.
 */
export function useUnsavedChanges(edited: boolean, title: string): () => void {
  const [released, setReleased] = useState(false);
  const disable = usePreventRemove(edited && !released, async ({ repeat }) => {
    if (!(await confirm({ title, message: "You'll lose what you've entered.", action: 'Discard', destructive: true }))) return;
    setReleased(true);
    repeat();
  });
  return () => {
    setReleased(true);
    disable();
  };
}
