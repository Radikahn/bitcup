import type { ReactElement, ReactNode } from 'react';
import { ScrollView } from 'react-native';

import type { Comment } from '@/api/models';
import { Text } from '../text';

/** Where an inline comment attaches. Exactly one of `from` (old file) or `to` (new file) is set. */
export interface DiffAnchor {
  path: string;
  from?: number;
  to?: number;
}
export interface DiffViewProps {
  /** Raw unified diff, as returned by the diff endpoints. May contain many files. */
  diff: string;
  /** Rendered above the files and scrolls with them. */
  header?: ReactElement;
  /** Scroll to this file once loaded. */
  initialPath?: string;
  /** Inline comments to place under their lines. File-level ones go under the file header. */
  comments?: Comment[];
  /** Renders one comment thread: the root and its replies, oldest first. */
  renderThread?: (thread: Comment[]) => ReactNode;
  /** Enables tapping a line to comment on it. */
  onPressLine?: (anchor: DiffAnchor) => void;
  onRefresh?: () => Promise<unknown>;
}
/** Contract only: the code-rendering feature replaces this body. Fills its parent and scrolls itself. */
export function DiffView({ diff, header }: DiffViewProps) {
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic">
      {header}
      <Text variant="mono">{diff}</Text>
    </ScrollView>
  );
}
