import { useState } from 'react';
import { View } from 'react-native';

import type { Comment } from '@/api/models';
import { useSession } from '@/auth/session-provider';
import { CommentThread } from '@/ui/rich';
import { useCommentActions, useTaskActions } from '../mutations';
import type { PullRequestRef } from '../types';
import { ComposerSheet } from './sheet';

/** A comment thread wired to this pull request: reply, edit, delete, resolve, and turn into a task. */
export function PullRequestThread({ pullRequest, thread, revision }: { pullRequest: PullRequestRef; thread: Comment[]; revision?: string }) {
  const { user } = useSession();
  const { onReply, onEdit, onDelete, onSetResolved } = useCommentActions(pullRequest);
  const tasks = useTaskActions(pullRequest);
  const [taskFor, setTaskFor] = useState<Comment | null>(null);
  return (
    <View>
      <CommentThread
        thread={thread}
        currentUserUuid={user.uuid}
        repo={{ workspace: pullRequest.workspace, repo: pullRequest.repo, ref: revision }}
        onReply={onReply}
        onEdit={onEdit}
        onDelete={onDelete}
        onSetResolved={onSetResolved}
        onCreateTask={setTaskFor}
      />
      <ComposerSheet
        visible={!!taskFor}
        title="New task"
        context={taskFor?.content.raw}
        placeholder="What needs doing?"
        submitTitle="Add task"
        draftKey={`task-${taskFor?.id}`}
        suggestion={null}
        onSubmit={(text) => tasks.add(text, taskFor!)}
        onClose={() => setTaskFor(null)}
      />
    </View>
  );
}
