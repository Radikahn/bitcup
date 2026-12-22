import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { path } from '@/api/client';
import { useFreshQuery } from '@/api/hooks';
import { useMembers } from '@/api/members';
import { useSession } from '@/auth/session-provider';
import { Button, ChipPicker, confirm, QueryScreen, Row, Screen, Section, space, SwitchField, Text, TextField } from '@/ui';
import { useAction } from '../api';
import { More, Note } from '../components';
import { BRANCH_TYPES, branchLabel, restrictionKind, RESTRICTION_KINDS, type Restriction } from '../restrictions';
import { apiPath, scopeKey, scopeName, useScope, type Scope } from '../scope';

export default function BranchRestriction() {
  const scope = useScope();
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  const query = useFreshQuery(
    ['branch-restrictions', ...scopeKey(scope), id],
    (client, signal) => client.get<Restriction>(`${apiPath(scope)}/branch-restrictions${path`/${id}`}`, { signal }),
    { enabled: !isNew },
  );
  return (
    <>
      <Stack.Screen options={{ title: isNew ? 'New restriction' : 'Restriction' }} />
      {isNew ? (
        <Screen>
          <Form scope={scope} />
        </Screen>
      ) : (
        <QueryScreen query={query}>{(rule) => <Form key={JSON.stringify(rule)} scope={scope} rule={rule} />}</QueryScreen>
      )}
    </>
  );
}

const capitalise = (s: string) => s[0].toUpperCase() + s.slice(1);

function Form({ scope, rule }: { scope: Scope; rule?: Restriction }) {
  const me = useSession().user.uuid;
  const [kind, setKind] = useState(rule?.kind ?? '');
  const [match, setMatch] = useState<Restriction['branch_match_kind']>(rule?.branch_match_kind ?? 'glob');
  const [pattern, setPattern] = useState(rule?.pattern ?? '');
  const [branchType, setBranchType] = useState(rule?.branch_type ?? 'development');
  const [count, setCount] = useState(String(rule?.value ?? 1));
  const [users, setUsers] = useState<string[]>(rule?.users?.map((u) => u.uuid) ?? []);
  const [groups, setGroups] = useState<{ slug: string; name?: string }[]>(rule?.groups ?? []);
  const [group, setGroup] = useState('');

  const url = `${apiPath(scope)}/branch-restrictions`;
  const keys = [['branch-restrictions', ...scopeKey(scope)]];
  const save = useAction(
    "Couldn't save the restriction",
    (client, body: object) => (rule ? client.put(`${url}/${rule.id}`, body) : client.post(url, body)),
    keys,
    () => router.back(),
  );
  const remove = useAction("Couldn't delete the restriction", (client, id: number) => client.delete(`${url}/${id}`), keys, () => router.back());

  if (!kind) {
    return (
      <Section title="What should be restricted?">
        {RESTRICTION_KINDS.map((k) => (
          <Row key={k.kind} title={k.premium ? `${k.title} (Premium)` : k.title} subtitle={<Text variant="caption" color="textMuted">{k.effect}</Text>} onPress={() => setKind(k.kind)} />
        ))}
      </Section>
    );
  }

  const info = restrictionKind(kind);
  const countValid = info.input !== 'count' || /^[1-9]\d*$/.test(count);
  const valid = countValid && (match === 'branching_model' || pattern.trim() !== '');
  const branches = branchLabel({ branch_match_kind: match, branch_type: branchType, pattern: pattern.trim() });

  const submit = async () => {
    // Leaving yourself off the list takes away your own push or merge.
    const locksMeOut = info.input === 'people' && !users.includes(me);
    const ok = await confirm({
      title: `${rule ? 'Save' : 'Add'} “${info.title}”?`,
      message: `Applies to ${branches} in ${scopeName(scope)}.${
        locksMeOut
          ? `\n\nYou aren't on the allowed list. You won't be able to ${kind === 'push' ? 'push' : 'merge'} unless one of the chosen groups includes you.`
          : ''
      }`,
      action: rule ? 'Save' : 'Add',
      destructive: locksMeOut,
    });
    if (!ok) return;
    save.mutate({
      kind,
      branch_match_kind: match,
      ...(match === 'glob' ? { pattern: pattern.trim() } : { branch_type: branchType }),
      ...(info.input === 'count' ? { value: Number(count) } : {}),
      ...(info.input === 'people' ? { users: users.map((uuid) => ({ uuid })), groups: groups.map(({ slug }) => ({ slug })) } : {}),
    });
  };
  const destroy = async (id: number) => {
    const ok = await confirm({
      title: `Delete “${info.title}”?`,
      message: `Removes this restriction from ${branches} in ${scopeName(scope)}.`,
      action: 'Delete restriction',
      destructive: true,
    });
    if (ok) remove.mutate(id);
  };

  return (
    <>
      <View style={{ gap: space.xs }}>
        <Text variant="title">{info.title}</Text>
        <Text color="textMuted">{info.effect}</Text>
        {info.mergeCheck ? <Note>Only blocks merging if “Block merging until checks pass” (Premium) covers the same branches.</Note> : null}
        {!rule ? <Button kind="plain" title="Choose a different restriction" onPress={() => setKind('')} /> : null}
      </View>

      <View style={{ gap: space.md }}>
        <ChipPicker
          label="Match branches by"
          value={match}
          onChange={setMatch}
          options={[
            { value: 'glob', label: 'Name pattern' },
            { value: 'branching_model', label: 'Branch type' },
          ]}
        />
        {match === 'glob' ? (
          <TextField
            label="Branch pattern"
            placeholder="main or release/*"
            hint="* matches any characters"
            value={pattern}
            onChangeText={setPattern}
            autoCapitalize="none"
            autoCorrect={false}
          />
        ) : (
          <>
            <ChipPicker label="Branch type" value={branchType} onChange={setBranchType} options={BRANCH_TYPES.map((t) => ({ value: t as string, label: capitalise(t) }))} />
            <Note>Branch types come from the branching model.</Note>
          </>
        )}
      </View>

      {info.input === 'count' ? (
        <TextField label={info.countLabel!} value={count} onChangeText={setCount} keyboardType="number-pad" error={countValid ? undefined : 'Enter a number of 1 or more.'} />
      ) : null}

      {info.input === 'people' ? (
        <>
          <Exceptions workspace={scope.workspace} me={me} saved={rule?.users ?? []} users={users} onChange={setUsers} />
          <Section title="Allowed groups" footer="Bitbucket doesn't let apps list groups. Add one by its ID.">
            {groups.map((g) => (
              <Row
                key={g.slug}
                title={g.name ?? g.slug}
                leading="people"
                accessibilityLabel={`Remove group ${g.name ?? g.slug}`}
                trailing="Remove"
                onPress={() => setGroups(groups.filter((x) => x.slug !== g.slug))}
              />
            ))}
          </Section>
          <TextField label="Group ID" value={group} onChangeText={setGroup} autoCapitalize="none" autoCorrect={false} />
          <Button
            kind="secondary"
            title="Add group"
            disabled={!group.trim()}
            onPress={() => {
              setGroups([...groups.filter((g) => g.slug !== group.trim()), { slug: group.trim() }]);
              setGroup('');
            }}
          />
        </>
      ) : null}

      <Button title={rule ? 'Save' : 'Add restriction'} disabled={!valid} loading={save.isPending} onPress={() => void submit()} />
      {rule ? <Button kind="danger" title="Delete restriction" icon="delete" loading={remove.isPending} onPress={() => void destroy(rule.id)} /> : null}
    </>
  );
}

function Exceptions({
  workspace,
  me,
  saved,
  users,
  onChange,
}: {
  workspace: string;
  me: string;
  saved: NonNullable<Restriction['users']>;
  users: string[];
  onChange: (users: string[]) => void;
}) {
  const members = useMembers(workspace);
  // Someone already allowed must show even if they've left, or are on a page not loaded yet.
  const listed = members.items.map((m) => m.user);
  const people = [...saved.filter((s) => !listed.some((u) => u.uuid === s.uuid)), ...listed];
  return (
    <>
      <Section title="Allowed people">
        {people.map((user) => (
          <View key={user.uuid} style={{ paddingHorizontal: space.lg, paddingVertical: space.xs }}>
            <SwitchField
              label={user.uuid === me ? `${user.display_name} (you)` : user.display_name}
              value={users.includes(user.uuid)}
              onValueChange={(on) => onChange(on ? [...users, user.uuid] : users.filter((u) => u !== user.uuid))}
            />
          </View>
        ))}
      </Section>
      <More result={members} />
    </>
  );
}
