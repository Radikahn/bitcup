import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { path } from '@/api/client';
import { useApiQuery, useFreshQuery } from '@/api/hooks';
import { Button, confirm, InlineError, Loading, QueryScreen, Screen, Section, space, SwitchField, TextField } from '@/ui';
import { useAction } from '../api';
import { Note } from '../components';
import { apiPath, scopeKey, scopeName, useScope, type Scope } from '../scope';
import type { HookEvent, Webhook } from '../types';
import { draftFrom, isHttps, isWebUrl, webhookPayload } from '../webhooks';

export default function WebhookScreen() {
  const scope = useScope();
  const { uid } = useLocalSearchParams<{ uid: string }>();
  const isNew = uid === 'new';
  const query = useFreshQuery(
    ['webhooks', ...scopeKey(scope), uid],
    (client, signal) => client.get<Webhook>(`${apiPath(scope)}/hooks${path`/${uid}`}`, { signal }),
    { enabled: !isNew },
  );
  return (
    <>
      <Stack.Screen options={{ title: isNew ? 'New webhook' : 'Webhook' }} />
      {isNew ? (
        <Screen>
          <Form scope={scope} />
        </Screen>
      ) : (
        <QueryScreen query={query}>{(hook) => <Form key={JSON.stringify(hook)} scope={scope} hook={hook} />}</QueryScreen>
      )}
    </>
  );
}

function Form({ scope, hook }: { scope: Scope; hook?: Webhook }) {
  const [draft, setDraft] = useState(() => draftFrom(hook));
  const set = (value: Partial<typeof draft>) => setDraft((d) => ({ ...d, ...value }));
  const url = `${apiPath(scope)}/hooks`;
  const own = hook ? `${url}${path`/${hook.uuid}`}` : url;
  const keys = [['webhooks', ...scopeKey(scope)]];
  const save = useAction("Couldn't save the webhook", (client, body: object) => (hook ? client.put(own, body) : client.post(url, body)), keys, () => router.back());
  const remove = useAction("Couldn't delete the webhook", (client) => client.delete(own), keys, () => router.back());

  const valid = isWebUrl(draft.url) && draft.events.length > 0;
  const insecure = isWebUrl(draft.url) && !isHttps(draft.url);

  const submit = async () => {
    if (insecure) {
      const ok = await confirm({
        title: 'Send without encryption?',
        message: `${draft.url.trim()} isn't HTTPS. Anyone on the network path can read what Bitbucket sends about ${scopeName(scope)}, and change it.`,
        action: 'Use HTTP',
        destructive: true,
      });
      if (!ok) return;
    }
    if (draft.removeSecret) {
      const ok = await confirm({
        title: 'Remove the secret?',
        message: `${draft.url.trim()} will no longer be able to verify that requests come from Bitbucket.`,
        action: 'Remove secret',
        destructive: true,
      });
      if (!ok) return;
    }
    save.mutate(webhookPayload(draft));
  };
  const destroy = async () => {
    const ok = await confirm({
      title: 'Delete webhook?',
      message: `Bitbucket will stop sending events from ${scopeName(scope)} to ${hook!.url}. Its secret is deleted too.`,
      action: 'Delete webhook',
      destructive: true,
    });
    if (ok) remove.mutate();
  };

  return (
    <>
      <View style={{ gap: space.lg }}>
        <TextField label="Description" value={draft.description} onChangeText={(description) => set({ description })} />
        <TextField
          label="URL"
          placeholder="https://"
          value={draft.url}
          onChangeText={(value) => set({ url: value })}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          error={draft.url && !isWebUrl(draft.url) ? 'Enter a full web address.' : undefined}
        />
        {insecure ? <Note tone="warning">Use HTTPS. Over plain HTTP, others can read and change what is sent.</Note> : null}
        <SwitchField label="Active" hint="Send events to this address" value={draft.active} onValueChange={(active) => set({ active })} />
        {!draft.removeSecret ? (
          <TextField
            label={hook?.secret_set ? 'New secret' : 'Secret'}
            hint={
              hook?.secret_set
                ? 'A secret is set. It can’t be shown; leave this blank to keep it.'
                : 'No secret set. With one, your server can check that requests come from Bitbucket.'
            }
            value={draft.secret}
            onChangeText={(secret) => set({ secret })}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
          />
        ) : null}
        {hook?.secret_set ? <SwitchField label="Remove secret" value={draft.removeSecret} onValueChange={(removeSecret) => set({ removeSecret, secret: '' })} /> : null}
      </View>
      <Events scope={scope} selected={draft.events} onChange={(events) => set({ events })} />
      {!draft.events.length ? <Note>Choose at least one event.</Note> : null}
      <Button title={hook ? 'Save' : 'Add webhook'} disabled={!valid} loading={save.isPending} onPress={() => void submit()} />
      {hook ? <Button kind="danger" title="Delete webhook" icon="delete" loading={remove.isPending} onPress={() => void destroy()} /> : null}
    </>
  );
}

function Events({ scope, selected, onChange }: { scope: Scope; selected: string[]; onChange: (events: string[]) => void }) {
  const subject = scope.kind === 'workspace' ? 'workspace' : 'repository';
  const query = useApiQuery(['hook-events', subject], (client, signal) =>
    // Public, and Bitbucket answers 403 if an API token is attached.
    client.getAll<HookEvent>(`/hook_events/${subject}`, { query: { pagelen: 100 }, anonymous: true, signal }),
  );
  if (query.error) return <InlineError error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <Loading label="Loading events" />;
  // The issue tracker is gone, but its events are still listed. Keep any already chosen.
  const events = query.data.filter((e) => e.category !== 'Issue' || selected.includes(e.event));
  return [...new Set(events.map((e) => e.category))].map((category) => {
    const inCategory = events.filter((e) => e.category === category);
    const ids = inCategory.map((e) => e.event);
    const all = ids.every((id) => selected.includes(id));
    return (
      <Section
        key={category}
        title={`${category} events`}
        action={
          <Button
            kind="plain"
            title={all ? 'Clear all' : 'Select all'}
            accessibilityHint={`${category} events`}
            onPress={() => onChange(all ? selected.filter((id) => !ids.includes(id)) : [...new Set([...selected, ...ids])])}
          />
        }>
        {inCategory.map((e) => (
          <View key={e.event} style={{ paddingHorizontal: space.lg, paddingVertical: space.xs }}>
            <SwitchField
              label={`${category}: ${e.label}`}
              hint={e.description}
              value={selected.includes(e.event)}
              onValueChange={(on) => onChange(on ? [...selected, e.event] : selected.filter((id) => id !== e.event))}
            />
          </View>
        ))}
      </Section>
    );
  });
}
