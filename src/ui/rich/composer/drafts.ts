import { sessionStore } from '@/auth/session-store';

/**
 * Unsent text, kept while the app runs. A composer inside a list disappears when it scrolls away,
 * and one in a sheet when the sheet is swiped down; neither should lose what was typed.
 * Memory only, so nothing written here outlives the app or reaches the disk.
 *
 * Kept per account: two of them can open the same pull request, and must not see each other's text.
 */
const drafts = new Map<string, Map<string, string>>();

/** Whose drafts to use. A composer asks once, since sending can finish after a switch of account. */
export const draftOwner = () => sessionStore.getState().activeId ?? '';

export const getDraft = (key: string | undefined, owner = draftOwner()) => (key ? drafts.get(owner)?.get(key) : undefined);
export function setDraft(key: string | undefined, text: string | undefined, owner = draftOwner()) {
  if (!key) return;
  if (text === undefined) drafts.get(owner)?.delete(key);
  else drafts.set(owner, (drafts.get(owner) ?? new Map<string, string>()).set(key, text));
}
/** For signing out of an account. The others keep theirs. */
export const clearDrafts = (owner: string) => void drafts.delete(owner);
