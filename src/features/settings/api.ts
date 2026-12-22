import { useMutation, useQueryClient, type QueryKey } from '@tanstack/react-query';

import type { BitbucketClient } from '@/api/client';
import { useClient } from '@/auth/session-provider';
import { hapticSuccess, showError } from '@/ui';

/** A change on the server: refreshes what it affects, and always says when it fails. */
export function useAction<V = void>(failureTitle: string, run: (client: BitbucketClient, input: V) => Promise<unknown>, invalidate: QueryKey[]) {
  const client = useClient();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: V) => run(client, input),
    onSuccess: async () => {
      hapticSuccess();
      await Promise.all(invalidate.map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    },
    onError: (error) => showError(failureTitle, error),
  });
}
