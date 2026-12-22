import { router, Stack, usePreventRemove } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';

import { encodeFilePath, type BitbucketClient, type Page } from '@/api/client';
import { ApiError } from '@/api/errors';
import { useApiQuery } from '@/api/hooks';
import type { Commit, TreeEntry } from '@/api/models';
import { useClient, useSession } from '@/auth/session-provider';
import { links, type RepoRef } from '@/lib/links';
import { Button, ChipPicker, confirm, ErrorState, hapticSuccess, Loading, Screen, showError, space, Text, TextField } from '@/ui';
import { getBranch, isNotFound, repoKey, repoPath, srcPath } from '../api';
import { commitChange, describeCommitFailure } from '../commit-changes';
import { basename, dirname, fileKind, isLossyText, joinPath, looksBinary, MAX_INLINE_BYTES } from '../files';
import { useInvalidateRepository, useRepoRoute, useRepository } from '../hooks';

interface Base {
  /** Undefined only in an empty repository. */
  parent: string | undefined;
  /** Null when the file can't be edited as text. */
  content: string | null;
}

export function EditFileScreen() {
  const { id, params } = useRepoRoute<'ref' | 'path' | 'dir' | 'remove' | 'new'>();
  const repository = useRepository(id);
  const branch = params.ref || repository.data?.mainbranch?.name;
  const filePath = params.path || undefined;
  const removing = params.remove === '1' && !!filePath;
  const base = useApiQuery(
    [...repoKey(id), 'edit-base', branch, filePath],
    (client, signal) => loadBase(client, id, branch!, filePath, signal),
    // The editor keeps what it started with; reopening it must read the branch afresh.
    { enabled: !!branch, gcTime: 0, staleTime: Infinity },
  );
  const error = base.error ?? (branch ? null : repository.error);
  const title = removing ? 'Delete file' : filePath ? `Edit ${basename(filePath)}` : 'New file';

  return (
    <>
      <Stack.Screen options={{ title }} />
      {base.data && branch ? (
        <Editor
          id={id}
          branch={branch}
          main={repository.data?.mainbranch?.name ?? branch}
          filePath={filePath}
          initialPath={filePath ?? joinPath(params.dir ?? '', params.new ?? '')}
          removing={removing}
          base={base.data}
        />
      ) : (
        <Screen>{error ? <ErrorState error={error} onRetry={() => void base.refetch()} /> : <Loading />}</Screen>
      )}
    </>
  );
}

async function loadBase(client: BitbucketClient, id: RepoRef, branch: string, filePath: string | undefined, signal: AbortSignal): Promise<Base> {
  const head = await getBranch(client, id, branch, signal);
  if (!head) {
    const { values } = await client.get<Page<Commit>>(`${repoPath(id)}/commits`, { query: { pagelen: 1 }, signal });
    if (!values.length && !filePath) return { parent: undefined, content: '' };
    throw new ApiError('not-found', `${branch} isn't a branch. Files can only be changed on a branch.`, 404);
  }
  const parent = head.target.hash;
  if (!filePath) return { parent, content: '' };
  const meta = await client.get<TreeEntry>(srcPath(id, parent, filePath), { query: { format: 'meta' }, signal });
  const kind = meta.type === 'commit_file' ? fileKind(meta) : null;
  if (!(kind === 'text' || kind === 'markdown') || (meta.type === 'commit_file' && (meta.size ?? 0) > MAX_INLINE_BYTES)) {
    return { parent, content: null };
  }
  const content = await client.getText(srcPath(id, parent, filePath), { signal });
  // Saving something that didn't decode cleanly would silently damage it.
  return { parent, content: looksBinary(content) || isLossyText(content) ? null : content };
}

/** The last commit to touch a file, as of `hash`. Tells whether it changed without its contents, which binary files don't show. */
async function lastChange(client: BitbucketClient, id: RepoRef, hash: string, filePath: string) {
  const { values } = await client.get<Page<{ commit: Commit }>>(`${repoPath(id)}/filehistory/${hash}/${encodeFilePath(filePath)}`, { query: { pagelen: 1 } });
  return values[0]?.commit.hash;
}

const usesCrlf = (text: string) => text.includes('\r\n') && !/(^|[^\r])\n/.test(text);

const validPath = (path: string) => !!path && path.split('/').every((part) => part && part !== '.' && part !== '..');

interface EditorProps {
  id: RepoRef;
  branch: string;
  main: string;
  filePath: string | undefined;
  initialPath: string;
  removing: boolean;
  base: Base;
}

function Editor({ id, branch, main, filePath, initialPath, removing, base }: EditorProps) {
  const client = useClient();
  const user = useSession().user;
  const invalidate = useInvalidateRepository(id);

  // Snapshots: a refetch must never replace what is being typed.
  const [original] = useState(base.content);
  const [crlf] = useState(() => usesCrlf(base.content ?? ''));
  // The text field drops a byte order mark, which some Windows tools need, so it is put back on saving.
  const mark = original?.startsWith('\uFEFF') ? '\uFEFF' : '';
  const text = (original ?? '').slice(mark.length);
  const normalized = crlf ? text.replace(/\r\n/g, '\n') : text;

  const [parent, setParent] = useState(base.parent);
  const [path, setPath] = useState(initialPath);
  const [content, setContent] = useState(normalized);
  const [message, setMessage] = useState('');
  const [target, setTarget] = useState<'current' | 'new'>('current');
  const [newBranch, setNewBranch] = useState(
    () => `${(user.nickname ?? user.display_name).toLowerCase().replace(/[^a-z0-9]+/g, '-')}/${removing ? 'delete' : 'update'}-files`,
  );
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const creating = !filePath;
  const readOnly = !removing && original === null;
  const changed = content !== normalized || (creating && path !== initialPath);
  const dirty = !removing && !readOnly && (changed || !!message);
  const verb = removing ? 'Delete' : creating ? 'Create' : 'Update';
  const defaultMessage = `${verb} ${basename(path) || 'file'}`;
  const ready = !readOnly && (removing || (creating ? validPath(path) : content !== normalized));

  // Leaving happens in an effect, once the guard has been lifted by a render.
  const [exit, setExit] = useState<(() => void) | null>(null);
  useEffect(() => exit?.(), [exit]);
  usePreventRemove(dirty && !exit, ({ repeat }) => {
    void confirm({ title: 'Discard changes?', message: "Your edits haven't been committed.", action: 'Discard', destructive: true }).then((ok) => {
      if (ok) setExit(() => repeat);
    });
  });

  const fail = async (error: unknown, toNewBranch: boolean) => {
    const failure = describeCommitFailure(error);
    if (failure.kind === 'restricted') {
      setTarget('new');
      setProblem(`${failure.message}. Commit to a new branch and open a pull request instead.`);
    } else if (failure.kind === 'moved' && !toNewBranch) {
      const head = await getBranch(client, id, branch);
      if (!head) return setProblem(`${branch} no longer exists. Commit to a new branch instead.`);
      let untouched = creating;
      if (filePath) {
        try {
          untouched =
            original === null
              ? (await lastChange(client, id, head.target.hash, filePath)) === (await lastChange(client, id, parent!, filePath))
              : (await client.getText(srcPath(id, head.target.hash, filePath))) === original;
        } catch (e) {
          if (!isNotFound(e)) throw e;
        }
      }
      if (untouched) {
        setParent(head.target.hash);
        setProblem(`${branch} has new commits, but none changed this file. Commit again to save.`);
      } else {
        setTarget('new');
        setProblem(
          `This file was changed on ${branch} while you were editing. Commit to a new branch, then open a pull request to combine the changes.`,
        );
      }
    } else {
      setProblem(failure.message);
    }
  };

  const save = async () => {
    const toNewBranch = target === 'new';
    const destination = toNewBranch ? newBranch.trim() : branch;
    if (removing) {
      const ok = await confirm({
        title: `Delete ${basename(path)}?`,
        message: `This commits the deletion to ${destination}.`,
        action: 'Delete',
        destructive: true,
      });
      if (!ok) return;
    }
    setSaving(true);
    setProblem(null);
    try {
      if (toNewBranch && (await getBranch(client, id, destination))) {
        return setProblem(`A branch called ${destination} already exists.`);
      }
      if (creating && parent) {
        const taken = await client.get(srcPath(id, parent, path), { query: { format: 'meta' } }).then(
          () => true,
          (e) => {
            if (isNotFound(e)) return false;
            throw e;
          },
        );
        if (taken) return setProblem(`${path} already exists.`);
      }
      const hash = await commitChange(client, id, {
        message: message.trim() || defaultMessage,
        branch: destination,
        parent,
        files: { [path]: removing ? null : mark + (crlf ? content.replace(/\n/g, '\r\n') : content) },
      });
      hapticSuccess();
      const openPullRequest =
        toNewBranch &&
        (await confirm({
          title: `Committed to ${destination}`,
          message: `Open a pull request to merge it into ${main}?`,
          action: 'Open pull request',
        }));
      setExit(() => () => {
        if (openPullRequest) router.replace(links.newPullRequest(id, destination));
        else if (toNewBranch) router.replace(links.commit(id, hash));
        // The file is gone, so go to its folder, not back to it.
        else if (removing) router.dismissTo(links.source(id, destination, dirname(path)));
        else router.back();
        void invalidate();
      });
    } catch (error) {
      await fail(error, toNewBranch).catch((e) => showError("Couldn't commit", e));
    } finally {
      setSaving(false);
    }
  };

  if (readOnly) {
    return (
      <Screen>
        <Text>This file can&apos;t be edited here. It&apos;s binary, very large, or not UTF-8 text.</Text>
      </Screen>
    );
  }

  return (
    <Screen>
      {creating ? (
        <TextField
          label="File path"
          value={path}
          onChangeText={setPath}
          autoCapitalize="none"
          autoCorrect={false}
          hint="Folders are created as needed, e.g. docs/setup.md"
          error={path && !validPath(path) ? 'Use names separated by single slashes' : undefined}
        />
      ) : (
        <Text variant="mono" color="textMuted">
          {path}
        </Text>
      )}
      {removing ? null : (
        <TextField
          label="Contents"
          value={content}
          onChangeText={setContent}
          multiline
          scrollEnabled={false}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          autoComplete="off"
          style={styles.code}
        />
      )}
      <TextField label="Commit message" value={message} onChangeText={setMessage} placeholder={defaultMessage} />
      {parent ? (
        <View style={styles.field}>
          <Text variant="caption" color="textMuted">
            Commit to
          </Text>
          <ChipPicker
            label="Commit to"
            value={target}
            onChange={(value) => {
              setTarget(value);
              setProblem(null);
            }}
            options={[
              { value: 'current', label: branch },
              { value: 'new', label: 'New branch' },
            ]}
          />
        </View>
      ) : null}
      {target === 'new' ? (
        <TextField label="New branch name" value={newBranch} onChangeText={setNewBranch} autoCapitalize="none" autoCorrect={false} />
      ) : null}
      {problem ? (
        <Text color="danger" accessibilityLiveRegion="assertive">
          {problem}
        </Text>
      ) : null}
      <Button
        title={removing ? 'Delete file' : 'Commit changes'}
        kind={removing ? 'danger' : 'primary'}
        onPress={() => void save()}
        loading={saving}
        disabled={!ready || (target === 'new' && !newBranch.trim())}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  field: { gap: space.xs },
  code: { fontFamily: Platform.select({ ios: 'Menlo', default: 'monospace' }), fontSize: 13, minHeight: 240 },
});
