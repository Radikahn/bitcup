import type { ReactNode } from 'react';

import { Screen, Sheet } from '@/ui';

/** A short form over the list it edits. */
export function FormSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Sheet title={title} onClose={onClose}>
      <Screen>{children}</Screen>
    </Sheet>
  );
}
