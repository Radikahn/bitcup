import { Storage } from 'expo-sqlite/kv-store';
import { useState } from 'react';

import { useSession } from '@/auth/session-provider';

const LIMIT = 8;

export function addRecent(list: string[], term: string): string[] {
  const value = term.trim();
  return value ? [value, ...list.filter((t) => t.toLowerCase() !== value.toLowerCase())].slice(0, LIMIT) : list;
}

/** Search terms, remembered per account on this device. */
export function useRecentSearches() {
  const key = `search.recent.${useSession().id}`;
  const [recent, setRecent] = useState<string[]>(() => {
    try {
      return JSON.parse(Storage.getItemSync(key) ?? '[]');
    } catch {
      return [];
    }
  });
  const save = (next: string[]) => {
    Storage.setItemSync(key, JSON.stringify(next));
    setRecent(next);
  };
  return {
    recent,
    remember: (term: string) => save(addRecent(recent, term)),
    clear: () => {
      Storage.removeItemSync(key);
      setRecent([]);
    },
  };
}
