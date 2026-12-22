import type { Rendered } from '@/api/models';
import { Text } from '../text';

export interface MarkdownProps {
  /** Source text, or a Bitbucket rendered object (its `raw` is used). */
  content: string | Rendered;
  /** Repo context for relative links, images and #123 / commit references. */
  repo?: { workspace: string; repo: string; ref?: string };
  /** Toggling `- [ ]` items; omit for read-only checkboxes. */
  onToggleTask?: (index: number, checked: boolean) => void;
}
/** Contract only: the code-rendering feature replaces this body. */
export function Markdown({ content }: MarkdownProps) {
  return <Text selectable>{typeof content === 'string' ? content : content.raw}</Text>;
}
