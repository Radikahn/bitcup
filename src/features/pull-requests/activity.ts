import type { Account, Comment } from '@/api/models';
import type { IconName, Tone } from '@/ui';
import { plural } from '@/lib/format';
import type { ActivityEntry, PullRequestUpdate } from './types';

export interface TimelineItem {
  key: string;
  date: string;
  who: Account | null;
  /** Follows the person's name: "Priya approved this". */
  what: string;
  icon: IconName;
  tone: Tone;
  /** Quoted text: a comment or a decline reason. */
  quote?: string;
  comment?: Comment;
}

const names = (accounts: Account[] = []) => accounts.map((a) => a.display_name).join(', ');

function describeUpdate(update: PullRequestUpdate, older: PullRequestUpdate | undefined): Pick<TimelineItem, 'what' | 'icon' | 'tone' | 'quote'> | null {
  if (!older) return { what: update.draft ? 'opened this as a draft' : 'opened this pull request', icon: 'pullRequest', tone: 'accent' };
  const changes = update.changes ?? {};
  if (changes.status) {
    if (update.state === 'MERGED') return { what: 'merged this', icon: 'merge', tone: 'success' };
    if (update.state === 'DECLINED') return { what: 'declined this', icon: 'declined', tone: 'danger', quote: update.reason || undefined };
    return { what: `changed the state to ${update.state.toLowerCase()}`, icon: 'pullRequest', tone: 'neutral' };
  }
  const parts: string[] = [];
  if (changes.draft) parts.push(changes.draft.new ? 'changed this to a draft' : 'marked this as ready for review');
  if (changes.title) parts.push(`renamed this from “${changes.title.old}”`);
  if (changes.description) parts.push('edited the description');
  if (changes.reviewers?.added?.length) parts.push(`added ${names(changes.reviewers.added)} as ${plural(changes.reviewers.added.length, 'reviewer').replace(/^1 /, 'a ').replace(/^\d+ /, '')}`);
  if (changes.reviewers?.removed?.length) parts.push(`removed ${names(changes.reviewers.removed)} from the reviewers`);
  const destination = update.destination?.branch?.name;
  if (destination && destination !== older.destination?.branch?.name) parts.push(`changed the destination to ${destination}`);
  if (parts.length) return { what: parts.join(', '), icon: 'edit', tone: 'neutral' };
  // Nothing says "pushed": the source commit just differs from the previous entry.
  if (update.source?.commit?.hash !== older.source?.commit?.hash) return { what: 'pushed new commits', icon: 'commit', tone: 'info' };
  return null; // bookkeeping entries, such as the ones written at creation
}

/**
 * Turns the raw log (newest first) into readable steps. While older pages remain, the oldest update is
 * held back, because what it changed can't be known yet.
 */
export function toTimeline(entries: ActivityEntry[], hasOlder: boolean, comments: Comment[] = []): TimelineItem[] {
  const byId = new Map(comments.map((c) => [c.id, c]));
  const updates = entries.filter((e) => e.update).map((e) => e.update!);
  let position = 0;
  return entries.flatMap((entry, index): TimelineItem[] => {
    const key = `${entries.length - index}`;
    if (entry.update) {
      const older = updates[++position];
      if (!older && hasOlder) return [];
      const described = describeUpdate(entry.update, older);
      return described ? [{ key: `u${entry.update.date}${key}`, date: entry.update.date, who: entry.update.author, ...described }] : [];
    }
    if (entry.approval) return [{ key: `a${entry.approval.date}`, date: entry.approval.date, who: entry.approval.user, what: 'approved this', icon: 'approved', tone: 'success' }];
    if (entry.changes_requested) {
      const { date, user } = entry.changes_requested;
      return [{ key: `r${date}`, date, who: user, what: 'requested changes', icon: 'requestChanges', tone: 'warning' }];
    }
    if (entry.comment && !entry.comment.deleted) {
      const full = byId.get(entry.comment.id) ?? entry.comment;
      const where = full.inline ? ` on ${full.inline.path ?? 'the code'}` : '';
      return [{ key: `c${full.id}`, date: full.created_on, who: full.user, what: `${full.parent ? 'replied' : 'commented'}${where}`, icon: 'comment', tone: 'neutral', quote: full.content.raw, comment: full }];
    }
    return []; // withdrawn approvals leave an empty entry behind
  });
}
