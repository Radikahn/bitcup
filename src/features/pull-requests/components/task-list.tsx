import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Button, Icon, InlineError, Loading, Section, space, Text, useColors } from '@/ui';
import { Markdown } from '@/ui/rich';
import { useTaskActions } from '../mutations';
import { useTasks } from '../queries';
import { draftKeyFor } from '../route';
import type { PullRequestRef, Task } from '../types';
import { ComposerSheet } from './sheet';

/** Every task, open ones first. Tap to complete; edit and delete sit beside each. */
export function TaskList({ pullRequest }: { pullRequest: PullRequestRef }) {
  const tasks = useTasks(pullRequest);
  const actions = useTaskActions(pullRequest);
  const [writing, setWriting] = useState<Task | 'new' | null>(null);
  const sorted = [...(tasks.data ?? [])].sort((a, b) => Number(a.state === 'RESOLVED') - Number(b.state === 'RESOLVED') || a.created_on.localeCompare(b.created_on));
  const open = sorted.filter((t) => t.state === 'UNRESOLVED').length;
  const editing = writing === 'new' ? null : writing;
  return (
    <>
      <Section title={open ? `Tasks (${open} open)` : 'Tasks'} action={<Button kind="plain" icon="add" title="Add" accessibilityHint="Adds a task" onPress={() => setWriting('new')} />}>
        {tasks.isPending ? <Loading /> : null}
        {tasks.isError ? <InlineError error={tasks.error} onRetry={() => void tasks.refetch()} /> : null}
        {tasks.data && !sorted.length ? (
          <Text color="textMuted" style={styles.empty}>
            No tasks yet.
          </Text>
        ) : null}
        {sorted.map((task) => (
          <TaskRow key={task.id} task={task} onToggle={() => void actions.toggle(task)} onEdit={() => setWriting(task)} onDelete={() => void actions.remove(task)} />
        ))}
      </Section>
      <ComposerSheet
        visible={!!writing}
        title={editing ? 'Edit task' : 'New task'}
        initialValue={editing?.content.raw}
        placeholder="What needs doing?"
        submitTitle={editing ? 'Save' : 'Add task'}
        draftKey={`${draftKeyFor(pullRequest)}-task-${editing?.id ?? 'new'}`}
        onSubmit={(text) => (editing ? actions.edit(editing, text) : actions.add(text))}
        onClose={() => setWriting(null)}
      />
    </>
  );
}

function TaskRow({ task, onToggle, onEdit, onDelete }: { task: Task; onToggle: () => void; onEdit: () => void; onDelete: () => void }) {
  const colors = useColors();
  const done = task.state === 'RESOLVED';
  return (
    <View style={styles.row}>
      <Pressable accessibilityRole="checkbox" accessibilityLabel={task.content.raw} accessibilityState={{ checked: done }} onPress={onToggle} style={styles.check}>
        {done ? <Icon name="approved" color="success" size={24} /> : <View style={[styles.circle, { borderColor: colors.textMuted }]} />}
      </Pressable>
      <View style={[styles.text, done && styles.done]}>
        <Markdown content={task.content} />
        <Text variant="caption" color="textMuted">
          {done && task.resolved_by ? `Done by ${task.resolved_by.display_name}` : `Added by ${task.creator?.display_name ?? 'Former user'}`}
        </Text>
      </View>
      <TaskButton icon="edit" label={`Edit task: ${task.content.raw}`} onPress={onEdit} />
      <TaskButton icon="delete" label={`Delete task: ${task.content.raw}`} onPress={onDelete} />
    </View>
  );
}
function TaskButton({ icon, label, onPress }: { icon: 'edit' | 'delete'; label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={styles.button}>
      <Icon name={icon} size={18} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  empty: { padding: space.lg },
  row: { flexDirection: 'row', alignItems: 'flex-start', paddingRight: space.xs, paddingVertical: space.xs },
  check: { width: 52, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  circle: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5 },
  text: { flex: 1, paddingVertical: space.sm, gap: 2 },
  done: { opacity: 0.6 },
  button: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
