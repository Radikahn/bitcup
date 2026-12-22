import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { ApiError } from '@/api/errors';
import { useApiQuery } from '@/api/hooks';
import type { Branch } from '@/api/models';
import { useClient } from '@/auth/session-provider';
import { Icon } from '../../icon';
import { Text } from '../../text';
import { radius, space, useColors } from '../../theme';
import { followLink } from './follow-link';
import type { Inline } from './parse';
import { imagePath, type ImageTarget } from './targets';

type ImageRun = Extract<Inline, { type: 'image' }>;

/** Loaded on arrival, at natural size up to the available width. */
export function MarkdownImage({ run }: { run: ImageRun }) {
  if (!run.image) return <Fallback run={run} />;
  return run.image.kind === 'repo' ? <RepoImage run={run} image={run.image} /> : <Picture run={run} source={{ uri: run.image.url }} />;
}

/** Repository files need the reader's credentials, which only ever go to Bitbucket's API. */
function RepoImage({ run, image }: { run: ImageRun; image: Extract<ImageTarget, { kind: 'repo' }> }) {
  const { workspace, repo, ref } = image;
  // Branch and tag names with slashes can't be in the path; the commit they point at can.
  const slashed = ref.includes('/');
  const target = useApiQuery(
    ['ref-target', workspace, repo, ref],
    (client, signal) => {
      const find = (kind: string) => client.get<Pick<Branch, 'target'>>(path`/repositories/${workspace}/${repo}/refs/${kind}/${ref}`, { query: { fields: 'target.hash' }, signal });
      return find('branches').catch((error: unknown) => {
        if (error instanceof ApiError && error.kind === 'not-found') return find('tags');
        throw error;
      });
    },
    { enabled: slashed },
  );
  const commit = slashed ? target.data?.target.hash : ref;
  const source = useMediaSource(commit && imagePath(image, commit));
  if (target.isError || source === 'failed') return <Fallback run={run} />;
  return source ? <Picture run={run} source={source} /> : null;
}

function useMediaSource(apiPath: string | undefined) {
  const client = useClient();
  const [source, setSource] = useState<{ uri: string; headers: Record<string, string> } | 'failed'>();
  useEffect(() => {
    if (!apiPath) return;
    let current = true;
    client.mediaSource(apiPath).then(
      (loaded) => current && setSource(loaded),
      () => current && setSource('failed'),
    );
    return () => {
      current = false;
    };
  }, [client, apiPath]);
  return source;
}

function Picture({ run, source }: { run: ImageRun; source: { uri: string; headers?: Record<string, string> } }) {
  const [size, setSize] = useState<{ width: number; height: number }>();
  const [failed, setFailed] = useState(false);
  if (failed) return <Fallback run={run} />;
  const picture = (
    <View style={size ? { width: size.width, maxWidth: '100%' } : styles.loading}>
      <Image
        source={source}
        // Private code, and what private comments link to, must not end up on disk.
        cachePolicy="memory"
        accessible={!run.link}
        accessibilityRole="image"
        accessibilityLabel={run.alt || 'Image'}
        contentFit="contain"
        contentPosition="left"
        onLoad={({ source: loaded }) => loaded.width > 0 && loaded.height > 0 && setSize({ width: loaded.width, height: loaded.height })}
        onError={() => setFailed(true)}
        style={size ? { width: '100%', aspectRatio: size.width / size.height } : styles.loading}
      />
    </View>
  );
  const { link } = run;
  if (!link) return picture;
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={run.alt || 'Image link'} onPress={() => followLink(link)} style={styles.shrink}>
      {picture}
    </Pressable>
  );
}

/** Says what is missing, and still offers the link when there is one. */
function Fallback({ run }: { run: ImageRun }) {
  const colors = useColors();
  const link = run.link ?? (run.image?.kind === 'web' ? { kind: 'web' as const, url: run.image.url } : undefined);
  const body = (
    <View style={[styles.fallback, { backgroundColor: colors.surfaceRaised }]}>
      <Icon name="file" size={14} />
      <Text variant="caption" color={link ? 'accent' : 'textMuted'} numberOfLines={2} style={styles.shrink}>
        {run.alt || 'Image not available'}
      </Text>
    </View>
  );
  if (!link) return body;
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={`${run.alt || 'Image'}, open`} hitSlop={8} onPress={() => followLink(link)}>
      {body}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  loading: { width: 160, height: 24 },
  shrink: { flexShrink: 1 },
  fallback: { flexDirection: 'row', alignItems: 'center', gap: space.xs, alignSelf: 'flex-start', maxWidth: '100%', paddingHorizontal: space.sm, paddingVertical: space.xs, borderRadius: radius.sm },
});
