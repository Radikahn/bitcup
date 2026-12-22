import { Stack } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useFreshQuery } from '@/api/hooks';
import { Button, confirm, QueryScreen, Section, space, SwitchField, TextField } from '@/ui';
import { useAction } from '../api';
import { branchingPayload, branchingProblems, KINDS, type BranchingSettings, type BranchSetting } from '../branching';
import { formStyles, Note } from '../components';
import { isRoleDenied, NeedsAdmin } from '../gate';
import { apiPath, scopeKey, scopeName, useScope, type Scope } from '../scope';
import type { OverrideSettings } from '../types';

export default function BranchingModel() {
  const scope = useScope();
  const url = `${apiPath(scope)}/branching-model/settings`;
  const query = useFreshQuery(['branching-model', ...scopeKey(scope)], async (client, signal) => {
    const [settings, override] = await Promise.all([
      client.get<BranchingSettings>(url, { signal }),
      scope.kind === 'repo' ? client.get<OverrideSettings>(`${apiPath(scope)}/override-settings`, { signal }) : null,
    ]);
    return { settings, inherited: override?.branching_model ?? false };
  });
  return (
    <>
      <Stack.Screen options={{ title: 'Branching model' }} />
      {isRoleDenied(query.error) ? (
        <NeedsAdmin scope={scope} />
      ) : (
        // Remounted when the server's answer changes, so the fields follow it.
        <QueryScreen query={query}>{(data) => <Form key={JSON.stringify(data)} scope={scope} url={url} {...data} />}</QueryScreen>
      )}
    </>
  );
}

const capitalise = (s: string) => s[0].toUpperCase() + s.slice(1);

function Form({ scope, url, settings, inherited }: { scope: Scope; url: string; settings: BranchingSettings; inherited: boolean }) {
  const [draft, setDraft] = useState<BranchingSettings>(() => ({
    development: settings.development,
    production: settings.production,
    branch_types: KINDS.map((kind) => settings.branch_types.find((t) => t.kind === kind) ?? { kind, enabled: false, prefix: `${kind}/` }),
  }));
  const problems = branchingProblems(draft);
  // Branching-model changes also move branch-type restrictions, and projects feed repositories.
  const keys = [['branching-model'], ['override-settings']];
  const save = useAction("Couldn't save the branching model", (client) => client.put(url, branchingPayload(draft)), keys);
  const inherit = useAction(
    "Couldn't change inheritance",
    (client, value: boolean) => client.put(`${apiPath(scope)}/override-settings`, { branching_model: value }),
    keys,
  );

  const submit = async () => {
    const ok = await confirm({
      title: 'Save branching model?',
      message: `Changes how branches in ${scopeName(scope)} are classified, including which ones branch-type restrictions protect.${
        scope.kind === 'project' ? ' Repositories that inherit it change too.' : ''
      }`,
      action: 'Save',
    });
    if (ok) save.mutate();
  };
  const changeInheritance = async (value: boolean) => {
    const ok = await confirm({
      title: value ? 'Use the project’s branching model?' : 'Give this repository its own model?',
      message: value
        ? `${scopeName(scope)} will follow its project, replacing its own branching model. Branch-type restrictions may then protect different branches.`
        : `${scopeName(scope)} will stop following changes to its project's branching model.`,
      action: value ? 'Inherit' : 'Stop inheriting',
      destructive: value,
    });
    if (ok) inherit.mutate(value);
  };

  const branch = (field: 'development' | 'production', value: Partial<BranchSetting>) => setDraft({ ...draft, [field]: { ...draft[field], ...value } });
  const branchFields = (field: 'development' | 'production') => (
    <>
      <SwitchField label="Use the main branch" value={draft[field].use_mainbranch} onValueChange={(v) => branch(field, { use_mainbranch: v })} disabled={inherited} />
      {!draft[field].use_mainbranch ? (
        <TextField
          label={`${capitalise(field)} branch`}
          value={draft[field].name ?? ''}
          onChangeText={(name) => branch(field, { name })}
          editable={!inherited}
          autoCapitalize="none"
          autoCorrect={false}
          error={problems[field] ?? (settings[field].is_valid === false && draft[field].name === settings[field].name ? 'This branch no longer exists.' : undefined)}
        />
      ) : null}
    </>
  );
  const padded = { paddingHorizontal: space.lg, paddingVertical: space.sm, gap: space.sm };

  return (
    <>
      {scope.kind === 'repo' ? (
        <View style={formStyles.fields}>
          <SwitchField
            label="Inherit from project"
            hint={inherited ? 'Turn off to change it for this repository' : 'This repository has its own model'}
            value={inherited}
            onValueChange={(v) => void changeInheritance(v)}
            disabled={inherit.isPending}
          />
        </View>
      ) : (
        <Note>Repositories in this project use this unless they have their own.</Note>
      )}
      <Section title="Development branch">
        <View style={padded}>{branchFields('development')}</View>
      </Section>
      <Section title="Production branch">
        <View style={padded}>
          <SwitchField label="Use a production branch" value={!!draft.production.enabled} onValueChange={(enabled) => branch('production', { enabled })} disabled={inherited} />
          {draft.production.enabled ? branchFields('production') : null}
        </View>
      </Section>
      <Section title="Branch prefixes">
        {draft.branch_types.map((type) => {
          const change = (value: Partial<typeof type>) => setDraft({ ...draft, branch_types: draft.branch_types.map((t) => (t.kind === type.kind ? { ...t, ...value } : t)) });
          return (
            <View key={type.kind} style={padded}>
              <SwitchField label={`${capitalise(type.kind)} branches`} value={type.enabled} onValueChange={(enabled) => change({ enabled })} disabled={inherited} />
              {type.enabled ? (
                <TextField
                  label={`${capitalise(type.kind)} prefix`}
                  value={type.prefix}
                  onChangeText={(prefix) => change({ prefix })}
                  editable={!inherited}
                  autoCapitalize="none"
                  autoCorrect={false}
                  error={problems[type.kind]}
                />
              ) : null}
            </View>
          );
        })}
      </Section>
      {!inherited ? <Button title="Save" loading={save.isPending} disabled={Object.keys(problems).length > 0} onPress={() => void submit()} /> : null}
    </>
  );
}
