import { router, Stack } from 'expo-router';
import { View } from 'react-native';

import { usePagedQuery } from '@/api/hooks';
import { plural } from '@/lib/format';
import { Button, Pill, Row, Text } from '@/ui';
import { AdminList, Note } from '../components';
import { apiPath, scopeKey, scopeName, settingsHref, useScope } from '../scope';
import type { Webhook } from '../types';
import { isHttps } from '../webhooks';

export default function Webhooks() {
  const scope = useScope();
  const result = usePagedQuery<Webhook>(['webhooks', ...scopeKey(scope)], `${apiPath(scope)}/hooks`, { pagelen: 50 });
  return (
    <>
      <Stack.Screen options={{ title: 'Webhooks' }} />
      <AdminList
        scope={scope}
        result={result}
        keyExtractor={(h) => h.uuid}
        empty={{ title: 'No webhooks', icon: 'webhook' }}
        header={
          <>
            <Note>Bitbucket sends details of events in {scopeName(scope)} to these addresses.</Note>
            <Button title="Add webhook" icon="add" onPress={() => router.push(settingsHref(scope, 'webhooks/new'))} />
          </>
        }
        renderItem={(hook) => (
          <Row
            title={hook.description || hook.url}
            subtitle={hook.description ? hook.url : ''}
            trailing={
              // The View keeps the pill centred in the row.
              <View>
                <Pill label={hook.active ? (isHttps(hook.url) ? 'On' : 'On, not HTTPS') : 'Off'} tone={hook.active ? (isHttps(hook.url) ? 'success' : 'warning') : 'neutral'} />
              </View>
            }
            href={settingsHref(scope, `webhooks/${encodeURIComponent(hook.uuid)}`)}>
            {/* Separate from the address, so a long one can't truncate it away. */}
            <Text variant="caption" color="textMuted">
              {plural(hook.events.length, 'event')} · {hook.secret_set ? 'Secret set' : 'No secret'}
            </Text>
          </Row>
        )}
      />
    </>
  );
}
