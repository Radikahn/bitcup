import { useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query';

import type { BitbucketClient } from '@/api/client';
import type { Comment, Participant, PullRequest } from '@/api/models';
import { useClient, useSession } from '@/auth/session-provider';
import { confirm, hapticSuccess, showError } from '@/ui';
import type { DiffAnchor } from '@/ui/rich';
import { updatePullRequest, type Edits } from './draft';
import { fetchPullRequest, keys, leaveQueue, pullRequestPath, refreshLists } from './queries';
import type { ReviewQueue } from './to-review';
import type { PullRequestRef, ReviewVerdict, Task } from './types';

/** After anything that changes what lists show about this pull request. */
export async function afterChange(queryClient: QueryClient, ref: PullRequestRef, options: { stillWaiting: boolean }) {
  // Too expensive to ask for again, so its copy of this pull request is changed in place.
  const patchToReview = (change: (pr: PullRequest) => PullRequest[]) =>
    queryClient.setQueryData<ReviewQueue>(
      keys.toReview(ref.workspace),
      (data) =>
        data && {
          ...data,
          pullRequests: data.pullRequests.flatMap((pr) =>
            pr.id === ref.id && pr.destination.repository?.full_name === `${ref.workspace}/${ref.repo}` ? change(pr) : [pr],
          ),
        },
    );
  if (!options.stillWaiting) patchToReview(() => []);
  await Promise.all([queryClient.invalidateQueries({ queryKey: keys.detail(ref) }), refreshLists(queryClient, ref.workspace)]);
  const latest = queryClient.getQueryData<PullRequest>(keys.detail(ref));
  if (latest) patchToReview((pr) => (latest.state !== 'OPEN' || latest.draft || latest.queued ? [] : [{ ...pr, ...latest }]));
}

/**
 * Bitbucket approves, merges and comments on whatever is newest, and can't be told which version was
 * read. So look first, and stop if the branch moved. The new version is then on screen, and trying
 * again accepts it.
 */
export async function refuseIfMoved(client: BitbucketClient, queryClient: QueryClient, ref: PullRequestRef, seen: PullRequest | undefined) {
  if (!seen) return;
  const latest = await fetchPullRequest(client, ref);
  const pushed = latest.source.commit?.hash !== seen.source.commit?.hash;
  if (!pushed && latest.destination.branch.name === seen.destination.branch.name) return;
  queryClient.setQueryData(keys.detail(ref), latest);
  void afterChange(queryClient, ref, { stillWaiting: true });
  throw new Error(
    pushed
      ? `${latest.source.branch.name} has new commits since you opened this. Look at the changes, then try again.`
      : `This now merges into ${latest.destination.branch.name}. Check that's right, then try again.`,
  );
}

function withVerdict(pr: PullRequest, user: Participant['user'], state: Participant['state']): PullRequest {
  const others = pr.participants ?? [];
  const role = pr.reviewers?.some((r) => r.uuid === user.uuid) ? 'REVIEWER' : 'PARTICIPANT';
  const mine: Participant = { type: 'participant', role, ...others.find((p) => p.user?.uuid === user.uuid), user, approved: state === 'approved', state };
  const known = others.some((p) => p.user?.uuid === user.uuid);
  return { ...pr, participants: known ? others.map((p) => (p.user?.uuid === user.uuid ? mine : p)) : [...others, mine] };
}

/** Approve, request changes, or (null) withdraw. Shows at once and rolls back if Bitbucket refuses. */
export function useSetVerdict(ref: PullRequestRef) {
  const client = useClient();
  const queryClient = useQueryClient();
  const { user } = useSession();
  const key = keys.detail(ref);
  return useMutation({
    mutationFn: async ({ from, to }: { from: ReviewVerdict | null; to: ReviewVerdict | null }) => {
      const endpoint = (verdict: ReviewVerdict) => `${pullRequestPath(ref)}/${verdict === 'approved' ? 'approve' : 'request-changes'}`;
      if (to === 'approved') await refuseIfMoved(client, queryClient, ref, queryClient.getQueryData<PullRequest>(key));
      if (to) await client.post(endpoint(to));
      else if (from) await client.delete(endpoint(from));
    },
    onMutate: async ({ to }) => {
      await queryClient.cancelQueries({ queryKey: key, exact: true });
      const previous = queryClient.getQueryData<PullRequest>(key);
      if (previous) queryClient.setQueryData(key, withVerdict(previous, user, to));
      return { previous };
    },
    onError: (error, { to }, context) => {
      // Not over a newer version that has arrived since.
      const isSame = context?.previous?.source.commit?.hash === queryClient.getQueryData<PullRequest>(key)?.source.commit?.hash;
      if (context?.previous && isSame) queryClient.setQueryData(key, context.previous);
      showError(to === 'approved' ? "Couldn't approve" : to ? "Couldn't request changes" : "Couldn't withdraw your review", error);
    },
    onSuccess: (_, { to }) => {
      if (to) hapticSuccess();
    },
    // Not awaited: the button should work again straight away, and onMutate cancels a refetch in its way.
    onSettled: (_, error, { to }) => {
      if (error) {
        void queryClient.invalidateQueries({ queryKey: key });
        return;
      }
      if (!to) void queryClient.invalidateQueries({ queryKey: keys.toReview(ref.workspace) });
      void afterChange(queryClient, ref, { stillWaiting: !to });
    },
  });
}

/** Comment actions, shaped for <CommentThread>. They reject on failure; the thread shows why. */
export function useCommentActions(ref: PullRequestRef) {
  const client = useClient();
  const queryClient = useQueryClient();
  const key = keys.part(ref, 'comments');
  const base = `${pullRequestPath(ref)}/comments`;
  const patch = (change: (comments: Comment[]) => Comment[]) => queryClient.setQueryData<Comment[]>(key, (comments) => comments && change(comments));
  const refresh = () => afterChange(queryClient, ref, { stillWaiting: true });
  const replace = (next: Comment) => patch((comments) => comments.map((c) => (c.id === next.id ? { ...c, ...next } : c)));

  const add = async (markdown: string, extra: { inline?: DiffAnchor; parent?: { id: number } } = {}) => {
    const comment = await client.post<Comment>(base, { content: { raw: markdown }, ...extra });
    patch((comments) => [...comments, comment]);
    void refresh();
    return comment;
  };
  return {
    add,
    onReply: (parent: Comment, markdown: string) => add(markdown, { parent: { id: parent.id } }),
    onEdit: async (comment: Comment, markdown: string) => {
      replace(await client.put<Comment>(`${base}/${comment.id}`, { content: { raw: markdown } }));
      void refresh();
    },
    onDelete: async (comment: Comment) => {
      await client.delete(`${base}/${comment.id}`);
      replace({ ...comment, deleted: true, content: { raw: '' } });
      void refresh();
    },
    onSetResolved: async (root: Comment, resolved: boolean) => {
      if (resolved) {
        replace({ ...root, resolution: await client.post<NonNullable<Comment['resolution']>>(`${base}/${root.id}/resolve`) });
      } else {
        await client.delete(`${base}/${root.id}/resolve`);
        replace({ ...root, resolution: null });
      }
      void refresh();
    },
  };
}

export function useTaskActions(ref: PullRequestRef) {
  const client = useClient();
  const queryClient = useQueryClient();
  const key = keys.part(ref, 'tasks');
  const base = `${pullRequestPath(ref)}/tasks`;
  const patch = (change: (tasks: Task[]) => Task[]) => queryClient.setQueryData<Task[]>(key, (tasks) => tasks && change(tasks));
  const refresh = () => afterChange(queryClient, ref, { stillWaiting: true });
  const replace = (next: Task) => patch((tasks) => tasks.map((t) => (t.id === next.id ? next : t)));
  return {
    add: async (text: string, comment?: Comment) => {
      const task = await client.post<Task>(base, { content: { raw: text }, ...(comment ? { comment: { id: comment.id } } : {}) });
      patch((tasks) => [...tasks, task]);
      void refresh();
    },
    edit: async (task: Task, text: string) => {
      replace(await client.put<Task>(`${base}/${task.id}`, { content: { raw: text } }));
      void refresh();
    },
    toggle: async (task: Task) => {
      const state = task.state === 'RESOLVED' ? 'UNRESOLVED' : 'RESOLVED';
      await queryClient.cancelQueries({ queryKey: key });
      replace({ ...task, state });
      try {
        await client.put(`${base}/${task.id}`, { state });
      } catch (error) {
        replace(task);
        showError("Couldn't update the task", error);
      }
      void refresh();
    },
    remove: async (task: Task) => {
      if (!(await confirm({ title: 'Delete this task?', message: task.content.raw, action: 'Delete', destructive: true }))) return;
      try {
        await client.delete(`${base}/${task.id}`);
        patch((tasks) => tasks.filter((t) => t.id !== task.id));
        void refresh();
      } catch (error) {
        showError("Couldn't delete the task", error);
      }
    },
  };
}

/** Everything in the detail screen's menu that changes the pull request itself. */
export function usePullRequestActions(ref: PullRequestRef) {
  const client = useClient();
  const queryClient = useQueryClient();
  return {
    save: async (changes: Edits, original?: Edits) => {
      const saved = await updatePullRequest(client, ref, changes, original);
      await afterChange(queryClient, ref, { stillWaiting: true });
      return saved;
    },
    decline: async (reason: string) => {
      // The field is `message` going in and `reason` coming out.
      await client.post(`${pullRequestPath(ref)}/decline`, { message: reason });
      hapticSuccess();
      await afterChange(queryClient, ref, { stillWaiting: false });
    },
    leaveQueue: async (queueUuid: string) => {
      await leaveQueue(client, ref, queueUuid);
      await afterChange(queryClient, ref, { stillWaiting: true });
    },
  };
}
