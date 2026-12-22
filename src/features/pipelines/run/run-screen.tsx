import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { ApiError } from '@/api/errors';
import { useApiQuery } from '@/api/hooks';
import type { Branch, Commit, PullRequest } from '@/api/models';
import { quote } from '@/api/query-string';
import { RefSheet } from '@/features/repositories/components/ref-picker';
import { useRepository } from '@/features/repositories/hooks';
import { shortHash } from '@/lib/format';
import { links, type RepoRef } from '@/lib/links';
import { useQueryParams } from '@/lib/query-params';
import {
  Button,
  ChipPicker,
  confirm,
  ErrorState,
  Icon,
  InlineError,
  Loading,
  Row,
  Screen,
  Section,
  space,
  SwitchField,
  Text,
  TextField,
} from '@/ui';
import { useRunPipeline } from '../actions';
import { repoKey, repoPath, usePipelinesSetup, useRepoRef } from '../api';
import { explain } from '../errors';
import { SetupNotice } from '../setup-notice';
import type { Variable } from '../types';
import { choicesFor, parseDefinitions, type Choice, type Definition, type RefKind, type VariableDefinition } from './definitions';
import { runRequest, type RunForm } from './request';

const FILE = 'bitbucket-pipelines.yml';
const looksSecret = (name: string) => /token|secret|password|passwd|private|api_?key|credential/i.test(name);

interface Ref {
  kind: RefKind;
  name: string;
}

interface Definitions {
  kind: RefKind;
  hash: string;
  /** Null when the ref has no pipelines file. */
  definitions: Definition[] | null;
  invalid?: string;
}

/** Finds the ref's commit, then reads the pipelines file as it was there. */
function useDefinitions(repo: RepoRef, ref: Ref | null, guess: boolean, pinned?: string) {
  return useApiQuery(
    [...repoKey('pipeline-definitions', repo), ref?.kind, ref?.name, pinned],
    async (client, signal): Promise<Definitions> => {
      const base = repoPath(repo);
      const at = async (kind: RefKind) => {
        const url = { branch: path`/refs/branches/${ref!.name}`, tag: path`/refs/tags/${ref!.name}`, commit: path`/commit/${ref!.name}` }[kind];
        const found = await client.get<Branch | Commit>(`${base}${url}`, { signal });
        return { kind, hash: 'target' in found ? found.target.hash : found.hash };
      };
      // A ref named in a link could be any of the three.
      const kinds: RefKind[] = guess ? ['branch', 'tag', 'commit'] : [ref!.kind];
      let found: { kind: RefKind; hash: string } | undefined;
      for (const kind of kinds) {
        try {
          found = await at(kind);
          break;
        } catch (error) {
          if (!(error instanceof ApiError && error.kind === 'not-found') || kind === kinds[kinds.length - 1]) throw error;
        }
      }
      const hash = pinned ?? found!.hash;
      try {
        const source = await client.getText(`${base}${path`/src/${hash}/`}${FILE}`, { signal });
        try {
          return { kind: found!.kind, hash, definitions: parseDefinitions(source) };
        } catch (error) {
          return { kind: found!.kind, hash, definitions: [], invalid: error instanceof Error ? error.message : 'It could not be read.' };
        }
      } catch (error) {
        if (error instanceof ApiError && error.kind === 'not-found') return { kind: found!.kind, hash, definitions: null };
        throw error;
      }
    },
    { enabled: !!ref },
  );
}

export function RunPipelineScreen() {
  const repo = useRepoRef();
  const params = useQueryParams<'ref' | 'refType' | 'commit' | 'definition'>();
  const setup = usePipelinesSetup(repo);
  const repository = useRepository(repo);

  const linked: Ref | null = params.ref
    ? { kind: params.refType === 'tag' ? 'tag' : 'branch', name: params.ref }
    : params.commit
      ? { kind: 'commit', name: params.commit }
      : null;
  const [picked, setPicked] = useState<Ref | null>(linked);
  const [typed, setTyped] = useState(linked?.kind === 'commit' ? linked.name : '');
  const [picking, setPicking] = useState(false);
  const [usePinned, setUsePinned] = useState(true);
  const main = repository.data?.mainbranch?.name;
  const ref: Ref | null = picked ?? (main ? { kind: 'branch', name: main } : null);
  // "Run again" asks for the old commit, until another ref is chosen.
  const pinned = usePinned && picked === linked && params.ref ? params.commit : undefined;
  const lookup = ref?.kind === 'commit' && !ref.name ? null : ref;
  const found = useDefinitions(repo, lookup, picked === linked && !!params.ref && !params.refType, pinned);
  const kind = found.data?.kind ?? ref?.kind ?? 'branch';

  // Tapping "Run" doesn't take focus from the field, so a hash can be on screen that isn't the one looked up.
  const typing = kind === 'commit' && typed.trim() !== (ref?.kind === 'commit' ? ref.name : '');

  const choose = (next: Ref) => {
    setPicked(next);
    setUsePinned(false);
  };

  return (
    <Screen onRefresh={found.refetch}>
      <Stack.Screen options={{ title: 'Run pipeline' }} />
      <SetupNotice repo={repo} setup={setup.data} />

      <View style={styles.group}>
        <Text variant="heading" accessibilityRole="header">
          Run on
        </Text>
        <ChipPicker
          label="Kind of ref"
          value={kind}
          onChange={(next) => {
            if (next === 'commit') choose({ kind: next, name: typed.trim() });
            else if (next === 'branch' && main) choose({ kind: next, name: main });
            else setPicking(true);
          }}
          options={[
            { value: 'branch', label: 'Branch' },
            { value: 'tag', label: 'Tag' },
            { value: 'commit', label: 'Commit' },
          ]}
        />
        {kind === 'commit' ? (
          <>
            <TextField
              label="Commit hash"
              value={typed}
              onChangeText={setTyped}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="done"
              onSubmitEditing={() => choose({ kind: 'commit', name: typed.trim() })}
              onBlur={() => typed.trim() && typed.trim() !== ref?.name && choose({ kind: 'commit', name: typed.trim() })}
              hint="At least the first 7 characters."
            />
          </>
        ) : (
          <Section>
            <Row
              leading={kind}
              title={ref?.name ?? 'Choose a ref'}
              subtitle={found.data ? `At ${shortHash(found.data.hash)}` : undefined}
              trailing={<Icon name="chevron" size={13} />}
              onPress={() => setPicking(true)}
              accessibilityLabel={`${kind === 'tag' ? 'Tag' : 'Branch'} ${ref?.name ?? 'not chosen'}. Change`}
            />
          </Section>
        )}
        {pinned ? <SwitchField label={`Use commit ${shortHash(pinned)}`} hint="Turn off to run the latest commit." value onValueChange={setUsePinned} /> : null}
      </View>

      {repository.error && !ref ? <ErrorState error={repository.error} onRetry={() => void repository.refetch()} /> : null}
      {!lookup || typing ? null : found.error ? (
        <InlineError error={explain(found.error)} onRetry={() => void found.refetch()} />
      ) : !found.data ? (
        <Loading />
      ) : found.data.definitions === null ? (
        <Notice title="Nothing to run here" message={`There is no ${FILE} at this ref. Add one to the root of the repository.`} />
      ) : found.data.invalid ? (
        <Notice title={`${FILE} has a mistake`} message={found.data.invalid} />
      ) : (
        <PipelineForm
          // A different ref can declare different pipelines, so the form starts over.
          key={`${found.data.hash} ${ref!.name}`}
          repo={repo}
          form={{ kind, name: ref!.name, hash: kind === 'commit' ? found.data.hash : pinned }}
          choices={choicesFor(found.data.definitions, kind, ref!.name)}
          preselect={params.definition}
          disabled={setup.data !== undefined && setup.data !== 'enabled'}
        />
      )}

      <RefSheet
        repo={repo}
        visible={picking}
        title="Choose a branch or tag"
        value={picked?.name}
        offer="branches and tags"
        onPick={(next) => next && choose({ kind: next.type, name: next.name })}
        onClose={() => setPicking(false)}
      />
    </Screen>
  );
}

function Notice({ title, message }: { title: string; message: string }) {
  return (
    <View style={styles.group}>
      <Text variant="heading">{title}</Text>
      <Text color="textMuted">{message}</Text>
    </View>
  );
}

function PipelineForm({
  repo,
  form,
  choices,
  preselect,
  disabled,
}: {
  repo: RepoRef;
  form: Pick<RunForm, 'kind' | 'name' | 'hash'>;
  choices: Choice[];
  preselect?: string;
  disabled: boolean;
}) {
  const [key, setKey] = useState(preselect ? `custom:${preselect}` : choices[0]?.key);
  const [values, setValues] = useState<Record<string, string>>({});
  const [secured, setSecured] = useState<Record<string, boolean>>({});
  const run = useRunPipeline(repo);
  const choice = choices.find((c) => c.key === key) ?? choices[0];

  const pullRequests = useApiQuery(
    [...repoKey('pipeline-pull-requests', repo), form.name],
    (client, signal) =>
      client.getAll<PullRequest>(`${repoPath(repo)}/pullrequests`, {
        query: { q: `source.branch.name = ${quote(form.name)} AND state = "OPEN"`, pagelen: 20 },
        signal,
      }),
    { enabled: choice?.type === 'pull-requests' },
  );
  // Names a repository variable already keeps secret should be secret here too.
  const stored = useApiQuery(
    [...repoKey('pipeline-variable-names', repo)],
    (client, signal) => client.getAll<Variable>(`${repoPath(repo)}/pipelines_config/variables`, { query: { pagelen: 100 }, signal }),
    { enabled: !!choice?.definition?.variables.length },
  );

  if (!choice) {
    return <Notice title="Nothing to run here" message="The pipelines file defines nothing that can be started on this ref." />;
  }

  const variables = choice.definition?.variables ?? [];
  const isSecured = (v: VariableDefinition) =>
    secured[v.name] ?? (!v.allowed && (looksSecret(v.name) || !!stored.data?.some((s) => s.key === v.name && s.secured)));
  const valueOf = (v: VariableDefinition) => values[`${choice.key}/${v.name}`] ?? v.default ?? v.allowed?.[0] ?? '';
  // A fork's branch can have the same name. Its pull request isn't from the branch chosen here.
  const pullRequest = pullRequests.data?.find((pr) => pr.source.repository && pr.source.repository.full_name === pr.destination.repository?.full_name);
  const blocked = disabled || (choice.type === 'pull-requests' && !pullRequest);

  const start = async () => {
    const where = form.kind === 'commit' ? shortHash(form.hash!) : form.name;
    if (!(await confirm({ title: 'Run pipeline?', message: `${choice.title} on ${where}. This uses build minutes.`, action: 'Run' }))) return;
    const request = runRequest({
      ...form,
      choice,
      pullRequest,
      // An empty value means "leave it unset", which lets a repository variable of the same name through.
      variables: variables.flatMap((v) => (valueOf(v) ? { key: v.name, value: valueOf(v), secured: isSecured(v) } : [])),
    });
    run.mutate(request, { onSuccess: (pipeline) => router.replace(links.pipeline(repo, pipeline.uuid)) });
  };

  return (
    <>
      <Section title="Pipeline">
        {choices.map((c) => (
          <Row
            key={c.key}
            title={c.title}
            subtitle={c.subtitle}
            trailing={c.key === choice.key ? <Icon name="check" color="accent" /> : undefined}
            onPress={() => setKey(c.key)}
            accessibilityLabel={`${c.title}${c.subtitle ? `, ${c.subtitle}` : ''}${c.key === choice.key ? ', selected' : ''}`}
          />
        ))}
      </Section>

      {choice.type === 'pull-requests' ? (
        pullRequests.error ? (
          <InlineError error={pullRequests.error} onRetry={() => void pullRequests.refetch()} />
        ) : pullRequests.isPending ? (
          <Loading />
        ) : pullRequest ? (
          <Text color="textMuted">{`Runs for pull request #${pullRequest.id}: ${pullRequest.title}`}</Text>
        ) : (
          <Text color="textMuted">This runs on pull requests, and there is no open one from this branch.</Text>
        )
      ) : null}

      {variables.map((v) => (
        <View key={`${choice.key}/${v.name}`} style={styles.group}>
          {v.allowed ? (
            <>
              <Text variant="caption" color="textMuted">
                {v.name}
              </Text>
              <ChipPicker
                label={v.name}
                value={valueOf(v)}
                onChange={(value) => setValues({ ...values, [`${choice.key}/${v.name}`]: value })}
                options={v.allowed.map((value) => ({ value, label: value }))}
              />
              {v.description ? (
                <Text variant="caption" color="textMuted">
                  {v.description}
                </Text>
              ) : null}
            </>
          ) : (
            <>
              <TextField
                label={v.name}
                value={valueOf(v)}
                onChangeText={(value) => setValues({ ...values, [`${choice.key}/${v.name}`]: value })}
                secureTextEntry={isSecured(v)}
                autoCapitalize="none"
                autoCorrect={false}
                hint={v.description}
              />
              <SwitchField
                label={`Keep ${v.name} secured`}
                hint="Hidden in logs and never shown again."
                value={isSecured(v)}
                onValueChange={(on) => setSecured({ ...secured, [v.name]: on })}
              />
            </>
          )}
        </View>
      ))}

      <Button title="Run pipeline" icon="play" loading={run.isPending} disabled={blocked} onPress={() => void start()} />
    </>
  );
}

const styles = StyleSheet.create({ group: { gap: space.sm } });
