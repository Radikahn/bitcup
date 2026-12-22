import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { Button, Screen, TextField } from '@/ui';
import { MemberList, Note } from '../components';
import { settingsHref, useScope } from '../scope';

export default function AddPermission() {
  const scope = useScope();
  const { type } = useLocalSearchParams<{ type: 'users' | 'groups' }>();
  const [group, setGroup] = useState('');
  const choose = (id: string) => router.replace(settingsHref(scope, 'permissions/access', { type, id }));
  return (
    <>
      <Stack.Screen options={{ title: type === 'groups' ? 'Add group' : 'Add person' }} />
      {type === 'groups' ? (
        <Screen>
          <Note>Bitbucket doesn’t let apps list groups. Paste the group’s ID, which is the UUID at the end of its page address on bitbucket.org.</Note>
          <TextField label="Group ID" value={group} onChangeText={setGroup} autoCapitalize="none" autoCorrect={false} />
          <Button title="Continue" disabled={!group.trim()} onPress={() => choose(group.trim())} />
        </Screen>
      ) : (
        <MemberList workspace={scope.workspace} onPick={(user) => choose(user.uuid)} />
      )}
    </>
  );
}
