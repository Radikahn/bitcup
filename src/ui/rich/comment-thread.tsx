import { View } from 'react-native';

import type { Comment } from '@/api/models';
import { Text } from '../text';
import { Markdown, type MarkdownProps } from './markdown';

export interface CommentThreadProps {
  /** The root comment followed by its replies, oldest first. */
  thread: Comment[];
  /** Enables edit and delete on the reader's own comments. */
  currentUserUuid: string;
  repo?: MarkdownProps['repo'];
  /** Each action appears only when its handler is given. Reject to show the error and keep the draft. */
  onReply?: (parent: Comment, markdown: string) => Promise<unknown>;
  onEdit?: (comment: Comment, markdown: string) => Promise<unknown>;
  onDelete?: (comment: Comment) => Promise<unknown>;
  onSetResolved?: (root: Comment, resolved: boolean) => Promise<unknown>;
  onCreateTask?: (comment: Comment) => void;
}
/** Contract only: the code-rendering feature replaces this body. */
export function CommentThread({ thread, repo }: CommentThreadProps) {
  return (
    <View>
      {thread.map((c) => (
        <View key={c.id}>
          <Text variant="label">{c.user?.display_name ?? 'Former user'}</Text>
          <Markdown content={c.content} repo={repo} />
        </View>
      ))}
    </View>
  );
}

/** Groups a flat comment list into threads, dropping deleted comments nobody replied to. */
export function toThreads(comments: Comment[]): Comment[][] {
  const byId = new Map(comments.map((c) => [c.id, c]));
  const rootOf = (c: Comment): Comment => {
    const parent = c.parent && byId.get(c.parent.id);
    return parent ? rootOf(parent) : c;
  };
  const threads = new Map<number, Comment[]>();
  for (const c of [...comments].sort((a, b) => a.created_on.localeCompare(b.created_on))) {
    const root = rootOf(c);
    if (!threads.has(root.id)) threads.set(root.id, [root]);
    if (c !== root) threads.get(root.id)!.push(c);
  }
  return [...threads.values()].filter((t) => t.some((c) => !c.deleted));
}
