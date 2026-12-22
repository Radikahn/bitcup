import { router, Stack } from 'expo-router';

import { path } from '@/api/client';
import type { Account } from '@/api/models';
import { confirm, Loading } from '@/ui';
import { useAction } from '../api';
import { MemberList } from '../components';
import { apiPath, scopeName, useScope } from '../scope';
import { useDefaultReviewers } from './default-reviewers';

export default function AddReviewer() {
  const scope = useScope();
  const current = useDefaultReviewers(scope);
  const add = useAction(
    "Couldn't add the reviewer",
    (client, user: Account) => client.put(`${apiPath(scope)}/default-reviewers${path`/${user.uuid}`}`),
    [['default-reviewers']],
  );
  const ask = async (user: Account) => {
    const ok = await confirm({
      title: `Add ${user.display_name}?`,
      message: `They'll be added as a reviewer to every new pull request in ${scopeName(scope)}.`,
      action: 'Add',
    });
    if (ok) add.mutate(user, { onSuccess: () => router.back() });
  };
  return (
    <>
      <Stack.Screen options={{ title: 'Add reviewer' }} />
      {add.isPending ? <Loading label="Adding reviewer" /> : <MemberList workspace={scope.workspace} taken={current.items.map((r) => r.user.uuid)} onPick={(user) => void ask(user)} />}
    </>
  );
}
