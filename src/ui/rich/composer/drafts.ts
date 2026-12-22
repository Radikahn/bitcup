/**
 * Unsent text, kept while the app runs. A composer inside a list disappears when it scrolls away,
 * and one in a sheet when the sheet is swiped down; neither should lose what was typed.
 * Memory only, so nothing written here outlives the app or reaches the disk.
 */
const drafts = new Map<string, string>();

export const getDraft = (key: string | undefined) => (key ? drafts.get(key) : undefined);
export function setDraft(key: string | undefined, text: string | undefined) {
  if (!key) return;
  if (text === undefined) drafts.delete(key);
  else drafts.set(key, text);
}
export const clearDrafts = () => drafts.clear();
