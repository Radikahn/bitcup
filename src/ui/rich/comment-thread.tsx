import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { Comment } from '@/api/models';
import { fullDate, plural, timeAgo } from '@/lib/format';
import { Avatar } from '../avatar';
import { confirm, Pill, showError } from '../controls';
import { Icon } from '../icon';
import { Text } from '../text';
import { space, useColors } from '../theme';
import { CommentComposer } from './comment-composer';
import { getDraft } from './composer/drafts';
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
  /** Called after the reader has confirmed. */
  onDelete?: (comment: Comment) => Promise<unknown>;
  onSetResolved?: (root: Comment, resolved: boolean) => Promise<unknown>;
  onCreateTask?: (comment: Comment) => void;
}

export function CommentThread({ thread, currentUserUuid, repo, onReply, onEdit, onDelete, onSetResolved, onCreateTask }: CommentThreadProps) {
  const root = thread[0];
  const replyKey = `reply-${root.id}`;
  const [opened, setOpened] = useState(false);
  const [replying, setReplying] = useState(() => getDraft(replyKey) !== undefined);
  const [busy, setBusy] = useState(false);
  const { resolution } = root;
  const visible = thread.filter((c) => !c.deleted).length;
  const people = thread.map((c) => c.user);

  const setResolved = async (resolved: boolean) => {
    setBusy(true);
    try {
      await onSetResolved!(root, resolved);
      setOpened(false);
    } catch (error) {
      showError(resolved ? "Couldn't resolve the thread" : "Couldn't reopen the thread", error);
    } finally {
      setBusy(false);
    }
  };

  if (resolution && !opened) {
    const summary = `Resolved by ${resolution.user?.display_name ?? 'a former user'}`;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: false }}
        accessibilityLabel={`${summary}, ${plural(visible, 'comment')}. Show`}
        onPress={() => setOpened(true)}
        style={styles.resolved}>
        <Icon name="approved" color="success" size={18} />
        <Text variant="caption" color="textMuted" style={styles.fill}>
          {summary} · {plural(visible, 'comment')}
        </Text>
        <Text variant="caption" color="accent" style={styles.bold}>
          Show
        </Text>
      </Pressable>
    );
  }
  const threadActions = replying ? null : (
    <>
      {onReply ? <Action title="Reply" onPress={() => setReplying(true)} /> : null}
      {onSetResolved && !root.pending ? <Action title={resolution ? 'Reopen' : 'Resolve'} disabled={busy} onPress={() => void setResolved(!resolution)} /> : null}
      {resolution ? <Action title="Hide" onPress={() => setOpened(false)} /> : null}
    </>
  );
  return (
    <View style={styles.thread}>
      {thread.map((comment, i) => (
        <OneComment
          key={comment.id}
          comment={comment}
          reply={comment !== root}
          own={comment.user?.uuid === currentUserUuid}
          repo={repo}
          people={people}
          onEdit={onEdit}
          onDelete={onDelete}
          onCreateTask={onCreateTask}>
          {i === thread.length - 1 ? threadActions : null}
        </OneComment>
      ))}
      {replying && onReply ? (
        <CommentComposer
          autoFocus
          placeholder="Write a reply"
          submitTitle="Reply"
          draftKey={replyKey}
          // A suggestion replaces lines of code, so only a thread on code can offer one.
          suggestion={root.inline ? '' : null}
          repo={repo}
          onCancel={() => setReplying(false)}
          onSubmit={async (markdown) => {
            await onReply(root, markdown);
            setReplying(false);
          }}
        />
      ) : null}
    </View>
  );
}

interface OneCommentProps extends Pick<CommentThreadProps, 'repo' | 'onEdit' | 'onDelete' | 'onCreateTask'> {
  comment: Comment;
  reply: boolean;
  own: boolean;
  people: MarkdownProps['people'];
  /** Actions for the whole thread, shown on its last comment. */
  children?: ReactNode;
}
function OneComment({ comment, reply, own, repo, people, onEdit, onDelete, onCreateTask, children }: OneCommentProps) {
  const colors = useColors();
  const editKey = `edit-${comment.id}`;
  const [editing, setEditing] = useState(() => getDraft(editKey) !== undefined);
  const [busy, setBusy] = useState(false);
  const indent = reply && [styles.reply, { borderLeftColor: colors.border }];

  // Its replies would make no sense without something in its place.
  if (comment.deleted) {
    return (
      <View style={indent}>
        <Text variant="caption" color="textMuted" style={styles.italic}>
          This comment was deleted
        </Text>
        {children ? <View style={styles.actions}>{children}</View> : null}
      </View>
    );
  }

  const name = comment.user?.display_name ?? 'Former user';
  // Both times are set separately on creation, so they differ by a few milliseconds.
  const edited = Date.parse(comment.updated_on) - Date.parse(comment.created_on) > 1_000;
  const remove = async () => {
    if (!(await confirm({ title: 'Delete this comment?', message: "This can't be undone.", action: 'Delete', destructive: true }))) return;
    setBusy(true);
    try {
      await onDelete!(comment);
    } catch (error) {
      showError("Couldn't delete the comment", error);
    } finally {
      setBusy(false);
    }
  };
  const canEdit = own && !!onEdit;
  const canDelete = own && !!onDelete;
  return (
    <View style={[styles.comment, indent]}>
      <View
        style={styles.byline}
        accessible
        accessibilityLabel={[name, fullDate(comment.created_on), edited && 'edited', comment.pending && 'pending'].filter(Boolean).join(', ')}>
        <Avatar account={comment.user} size={26} />
        <Text variant="label" style={styles.name}>
          {name}
        </Text>
        <Text variant="caption" color="textMuted">
          {timeAgo(comment.created_on)}
          {edited ? ' · edited' : ''}
        </Text>
        {comment.pending ? <Pill label="Pending" tone="warning" /> : null}
      </View>
      {editing ? (
        <CommentComposer
          autoFocus
          initialValue={comment.content.raw}
          submitTitle="Save"
          suggestion={comment.inline ? '' : null}
          placeholder="Edit your comment"
          draftKey={editKey}
          repo={repo}
          onCancel={() => setEditing(false)}
          onSubmit={async (markdown) => {
            await onEdit!(comment, markdown);
            setEditing(false);
          }}
        />
      ) : (
        <>
          <Markdown content={comment.content} repo={repo} people={people} />
          {children || canEdit || canDelete || onCreateTask ? (
            <View style={styles.actions}>
              {children}
              {canEdit ? <Action title="Edit" disabled={busy} onPress={() => setEditing(true)} /> : null}
              {canDelete ? <Action title="Delete" disabled={busy} onPress={() => void remove()} /> : null}
              {onCreateTask ? <Action title="Create task" disabled={busy} onPress={() => onCreateTask(comment)} /> : null}
            </View>
          ) : null}
        </>
      )}
    </View>
  );
}

function Action({ title, onPress, disabled }: { title: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} style={styles.action}>
      {({ pressed }) => (
        <Text variant="caption" color="accent" style={[styles.bold, { opacity: pressed || disabled ? 0.5 : 1 }]}>
          {title}
        </Text>
      )}
    </Pressable>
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

const styles = StyleSheet.create({
  fill: { flex: 1 },
  bold: { fontWeight: '600' },
  italic: { fontStyle: 'italic' },
  thread: { gap: space.md },
  resolved: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44 },
  comment: { gap: space.sm },
  reply: { borderLeftWidth: 2, paddingLeft: space.md },
  byline: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.sm },
  name: { fontWeight: '600', flexShrink: 1 },
  // Pulled in so that 44pt targets don't leave holes in the text rhythm.
  actions: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.lg, marginVertical: -space.sm },
  action: { minHeight: 44, minWidth: 44, justifyContent: 'center' },
});
