import { router, Stack } from 'expo-router';
import { View } from 'react-native';

import { path } from '@/api/client';
import { usePagedQuery } from '@/api/hooks';
import type { Account } from '@/api/models';
import { Avatar, Button, confirm, Pill, Row } from '@/ui';
import { useAction } from '../api';
import { AdminList, Deletable, Note } from '../components';
import { apiPath, scopeKey, scopeName, settingsHref, useScope, type Scope } from '../scope';
import type { DefaultReviewer } from '../types';

/** A repository's list includes what it inherits, so it says where each person comes from. */
export function useDefaultReviewers(scope: Scope) {
  const list = scope.kind === 'repo' ? 'effective-default-reviewers' : 'default-reviewers';
  return usePagedQuery<DefaultReviewer>(['default-reviewers', ...scopeKey(scope)], `${apiPath(scope)}/${list}`, { pagelen: 50 });
}

export default function DefaultReviewers() {
  const scope = useScope();
  const result = useDefaultReviewers(scope);
  const remove = useAction(
    "Couldn't remove the reviewer",
    (client, user: Account) => client.delete(`${apiPath(scope)}/default-reviewers${path`/${user.uuid}`}`),
    [['default-reviewers']],
  );
  const inherited = (r: DefaultReviewer) => scope.kind === 'repo' && r.reviewer_type === 'project';
  const ask = async (user: Account) => {
    const ok = await confirm({
      title: `Remove ${user.display_name}?`,
      message: `They'll no longer be added to new pull requests in ${scopeName(scope)}. Open pull requests don't change.`,
      action: 'Remove',
      destructive: true,
    });
    if (ok) remove.mutate(user);
  };
  return (
    <>
      <Stack.Screen options={{ title: 'Default reviewers' }} />
      <AdminList
        scope={scope}
        result={result}
        keyExtractor={(r) => `${r.reviewer_type}-${r.user.uuid}`}
        empty={{ title: 'No default reviewers', icon: 'people' }}
        header={
          <>
            <Note>Added automatically to every new pull request{scope.kind === 'project' ? ' in this project’s repositories' : ''}.</Note>
            <Button title="Add reviewer" icon="add" onPress={() => router.push(settingsHref(scope, 'default-reviewers/add'))} />
            {result.items.some(inherited) ? <Note>Reviewers marked “From project” are changed in the project’s settings.</Note> : null}
          </>
        }
        renderItem={(reviewer) =>
          inherited(reviewer) ? (
            <Row
              title={reviewer.user.display_name}
              leading={<Avatar account={reviewer.user} />}
              trailing={
                <View>
                  <Pill label="From project" />
                </View>
              }
            />
          ) : (
            <Deletable label={`Remove ${reviewer.user.display_name}`} onDelete={() => void ask(reviewer.user)}>
              <Row title={reviewer.user.display_name} leading={<Avatar account={reviewer.user} />} />
            </Deletable>
          )
        }
      />
    </>
  );

}
