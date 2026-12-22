import { Image } from 'expo-image';
import { router, Stack } from 'expo-router';
import { useHeaderHeight } from 'expo-router/react-navigation';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useApiQuery } from '@/api/hooks';
import type { TreeEntry } from '@/api/models';
import { useClient, useSession } from '@/auth/session-provider';
import { fileSize, shortHash } from '@/lib/format';
import { links, type RepoRef } from '@/lib/links';
import { ChipPicker, EmptyState, ErrorState, Glass, IconButton, type IconName, Loading, MAX_CONTENT_WIDTH, radius, Screen, showError, space, Text, useColors } from '@/ui';
import { CodeView, Markdown } from '@/ui/rich';
import { repoKey, srcPath } from '../api';
import { RefPicker } from '../components/ref-picker';
import { shareSourceFile } from '../export-file';
import { basename, dirname, fileKind, isMarkdown, looksBinary, MAX_INLINE_BYTES, resolveLink, webUrl, type FileKind } from '../files';
import { useCopy, useRepoRoute, useResolvedRef } from '../hooks';
import type { ResolvedRef } from '../types';

export function FileScreen() {
  const { id, params } = useRepoRoute<'ref' | 'path' | 'line'>();
  const filePath = params.path ?? '';
  const resolved = useResolvedRef(id, params.ref);
  const hash = resolved.data?.hash;
  const meta = useApiQuery(
    [...repoKey(id), 'meta', hash, filePath],
    (client, signal) => client.get<TreeEntry>(srcPath(id, hash!, filePath), { query: { format: 'meta' }, signal }),
    { enabled: !!hash },
  );
  const error = resolved.error ?? meta.error;

  return (
    <>
      <Stack.Screen options={{ title: basename(filePath) }} />
      {meta.data && resolved.data ? (
        meta.data.type === 'commit_directory' ? (
          <Screen>
            <EmptyState
              title="This is a folder"
              icon="folder"
              action={{ title: 'Open folder', onPress: () => router.replace(links.source(id, params.ref, filePath)) }}
            />
          </Screen>
        ) : (
          <File id={id} gitRef={resolved.data} file={meta.data} line={params.line ? Number(params.line) : undefined} />
        )
      ) : (
        <Screen>
          {error ? (
            <ErrorState
              error={error}
              onRetry={() => {
                void resolved.refetch();
                if (hash) void meta.refetch();
              }}
            />
          ) : (
            <Loading />
          )}
        </Screen>
      )}
    </>
  );
}

type FileMeta = Extract<TreeEntry, { type: 'commit_file' }>;

const TEXTUAL: FileKind[] = ['text', 'markdown', 'symlink', 'submodule'];

function File({ id, gitRef, file, line }: { id: RepoRef; gitRef: ResolvedRef; file: FileMeta; line?: number }) {
  const client = useClient();
  const demo = useSession().kind === 'demo';
  const colors = useColors();
  const headerHeight = useHeaderHeight();
  const { copied, copy } = useCopy();
  const [showLarge, setShowLarge] = useState(false);
  // Opening at a line only makes sense in the source.
  const [mode, setMode] = useState<'rendered' | 'raw'>(line ? 'raw' : 'rendered');
  const [sharing, setSharing] = useState(false);
  const kind = fileKind(file);
  const apiPath = srcPath(id, gitRef.hash, file.path);
  const wanted = TEXTUAL.includes(kind) || (kind === 'large' && showLarge);
  const content = useApiQuery([...repoKey(id), 'file', gitRef.hash, file.path], (c, signal) => c.getText(apiPath, { signal }), {
    enabled: wanted,
  });
  const text = wanted ? content.data : undefined;
  const code = text !== undefined && !looksBinary(text) && (kind === 'text' || kind === 'markdown' || kind === 'large');
  const onBranch = gitRef.kind === 'branch';
  const permalink = webUrl.file(id, gitRef.hash, file.path, line ? String(line) : undefined);
  const editable = onBranch && code && (file.size ?? 0) <= MAX_INLINE_BYTES;

  const share = async () => {
    setSharing(true);
    try {
      await shareSourceFile(client, apiPath, file.path, demo);
    } catch (e) {
      showError("Couldn't share the file", e);
    } finally {
      setSharing(false);
    }
  };
  const editRoute = (remove: boolean) =>
    router.push({
      pathname: '/repo/[workspace]/[repo]/edit-file',
      params: { ...id, ref: gitRef.name, path: file.path, ...(remove ? { remove: '1' } : {}) },
    });
  const openInBrowser = () => void WebBrowser.openBrowserAsync(permalink).catch((e) => showError("Couldn't open the browser", e));
  const actions: { icon: IconName; label: string; onPress: () => void }[] = [
    // The code view has its own copy button, so only a rendered page needs one here.
    ...(code && kind === 'markdown' && mode === 'rendered'
      ? [{ icon: 'copy' as const, label: 'Copy contents', onPress: () => void copy('Contents copied', text!) }]
      : []),
    ...(kind === 'submodule' ? [] : [{ icon: 'share' as const, label: 'Share file', onPress: () => void share() }]),
    { icon: 'link', label: 'Copy permalink', onPress: () => void copy('Permalink copied', permalink) },
    {
      icon: 'history',
      label: 'File history',
      onPress: () =>
        router.push({ pathname: '/repo/[workspace]/[repo]/file-history', params: { ...id, ref: gitRef.name, path: file.path } }),
    },
    ...(editable ? [{ icon: 'edit' as const, label: 'Edit file', onPress: () => editRoute(false) }] : []),
    ...(onBranch && kind !== 'submodule' ? [{ icon: 'delete' as const, label: 'Delete file', onPress: () => editRoute(true) }] : []),
  ];

  const notice = (title: string, message: string, icon: IconName, action?: { title: string; onPress: () => void }) => (
    <ScrollView>
      <EmptyState title={title} message={message} icon={icon} action={action} />
    </ScrollView>
  );
  const body = () => {
    const size = fileSize(file.size ?? 0);
    if (kind === 'image') return <RepoImage id={id} hash={gitRef.hash} file={file} />;
    if (kind === 'lfs') {
      return notice('Stored with Git LFS', "BitCup doesn't show files kept in large file storage.", 'file', {
        title: 'Open in browser',
        onPress: openInBrowser,
      });
    }
    if (kind === 'binary') return notice('Binary file', `${size}. There's nothing to show as text.`, 'file', { title: 'Share file', onPress: () => void share() });
    if (kind === 'too-large') {
      return notice('Too large to show', `This file is ${size}.`, 'file', { title: 'Share file', onPress: () => void share() });
    }
    if (kind === 'large' && !showLarge) {
      return notice('Large file', `This file is ${size}, so showing it may be slow.`, 'file', {
        title: 'Show anyway',
        onPress: () => setShowLarge(true),
      });
    }
    if (text === undefined) {
      return content.error ? <ErrorState error={content.error} onRetry={() => void content.refetch()} /> : <Loading />;
    }
    if (kind === 'symlink') {
      const target = resolveLink(file.path, text);
      return notice(
        'Symbolic link',
        `Points to ${text.trim()}`,
        'link',
        target ? { title: 'Open target', onPress: () => router.push(links.file(id, target, gitRef.name)) } : undefined,
      );
    }
    if (kind === 'submodule') {
      const commit = /[0-9a-f]{40}/.exec(text)?.[0];
      return notice(
        'Submodule',
        commit ? `Another repository, pinned to commit ${shortHash(commit)}.` : 'Another repository included at this path.',
        'repository',
      );
    }
    if (looksBinary(text)) return notice('Binary file', `${size}. There's nothing to show as text.`, 'file');
    if (kind === 'markdown' && mode === 'rendered') {
      return (
        <ScrollView contentContainerStyle={styles.markdown}>
          <Markdown content={text} repo={{ ...id, ref: gitRef.name, path: file.path }} />
        </ScrollView>
      );
    }
    return <CodeView code={text} path={file.path} highlightLine={line} />;
  };

  return (
    // The navigation bar is translucent, and this toolbar doesn't scroll, so start below the bar.
    <SafeAreaView edges={['left', 'right']} style={[styles.fill, { backgroundColor: colors.background, paddingTop: headerHeight }]}>
      <View style={styles.header}>
        <Text variant="caption" color="textMuted" numberOfLines={2}>
          {[dirname(file.path), fileSize(file.size ?? 0)].filter(Boolean).join(' · ')}
          {file.attributes?.includes('executable') ? ' · Executable' : ''}
        </Text>
        <View style={styles.actions}>
          <RefPicker repo={id} value={gitRef.name} onSelect={(ref) => router.setParams({ ref, line: undefined })} />
          <Glass style={styles.icons}>
            {actions.map((action) => (
              <IconButton key={action.label} {...action} />
            ))}
          </Glass>
        </View>
        {copied || sharing ? (
          <Text variant="caption" color="success" accessibilityLiveRegion="polite">
            {sharing ? 'Preparing to share' : copied}
          </Text>
        ) : null}
        {code && isMarkdown(file.path) ? (
          <ChipPicker
            label="Markdown view"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'rendered', label: 'Rendered' },
              { value: 'raw', label: 'Raw' },
            ]}
          />
        ) : null}
        {!onBranch ? (
          <Text variant="caption" color="textMuted">
            Switch to a branch to edit this file.
          </Text>
        ) : null}
      </View>
      <View style={styles.sheet}>{body()}</View>
    </SafeAreaView>
  );
}

function RepoImage({ id, hash, file }: { id: RepoRef; hash: string; file: FileMeta }) {
  const demo = useSession().kind === 'demo';
  const [failed, setFailed] = useState(false);
  const apiPath = srcPath(id, hash, file.path);
  const source = useApiQuery(
    [...repoKey(id), 'image', hash, file.path],
    async (client, signal) => {
      // The sample server isn't reachable by the native image loader, so hand it the bytes.
      if (demo) return { uri: `data:${file.mimetype};charset=utf-8,${encodeURIComponent(await client.getText(apiPath, { signal }))}` };
      return client.mediaSource(apiPath);
    },
    // The headers carry a token that may be renewed, so don't keep them around.
    { gcTime: 0 },
  );
  if (failed || source.error) return <EmptyState title="Couldn't show this image" icon="error" />;
  if (!source.data) return <Loading />;
  return (
    <Image
      source={source.data}
      style={styles.image}
      contentFit="contain"
      // Repository contents stay off disk unless the reader exports them.
      cachePolicy="memory"
      accessibilityLabel={basename(file.path)}
      onError={() => setFailed(true)}
    />
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheet: { flex: 1, overflow: 'hidden', borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, borderCurve: 'continuous' },
  header: { paddingHorizontal: space.lg, paddingVertical: space.sm, gap: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  icons: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: space.xs, borderRadius: radius.lg },
  markdown: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center', padding: space.lg },
  image: { flex: 1, margin: space.lg },
});
