import { useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';

import { usePagedQuery } from '@/api/hooks';
import type { Branch, Tag } from '@/api/models';
import { quote } from '@/api/query-string';
import { shortHash } from '@/lib/format';
import type { RepoRef } from '@/lib/links';
import { useDebounced } from '@/lib/use-debounced';
import { Button, ChipPicker, PagedList, Row, space, Text, TextField, useColors } from '@/ui';
import { repoKey, repoPath } from './api';

export interface PickedRef {
  type: 'branch' | 'tag';
  name: string;
  hash: string;
}

/** Full-height sheet for choosing a branch, or a tag when `tags` is set. */
export function RefPicker({
  repo,
  tags,
  anyLabel,
  onPick,
  onClose,
}: {
  repo: RepoRef;
  tags?: boolean;
  /** Offers a first row that picks nothing, for clearing a filter. */
  anyLabel?: string;
  onPick: (ref: PickedRef | null) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const [type, setType] = useState<PickedRef['type']>('branch');
  const [search, setSearch] = useState('');
  const query = useDebounced(search.trim());
  const refs = usePagedQuery<Branch | Tag>(
    repoKey(type === 'branch' ? 'pipeline-branches' : 'pipeline-tags', repo),
    `${repoPath(repo)}/refs/${type === 'branch' ? 'branches' : 'tags'}`,
    { q: query ? `name ~ ${quote(query)}` : undefined, sort: '-target.date', pagelen: 50 },
  );

  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.sheet, { backgroundColor: colors.background }]}>
        <View style={styles.header}>
          <Text variant="heading" accessibilityRole="header" style={styles.flex}>
            {tags ? 'Choose a ref' : 'Choose a branch'}
          </Text>
          <Button kind="plain" title="Cancel" onPress={onClose} />
        </View>
        <View style={styles.controls}>
          {tags ? (
            <ChipPicker
              label="Kind of ref"
              value={type}
              onChange={setType}
              options={[
                { value: 'branch', label: 'Branches' },
                { value: 'tag', label: 'Tags' },
              ]}
            />
          ) : null}
          <TextField label="Filter by name" value={search} onChangeText={setSearch} autoCapitalize="none" autoCorrect={false} />
          {anyLabel ? <Button kind="secondary" title={anyLabel} onPress={() => onPick(null)} /> : null}
        </View>
        <PagedList
          result={refs}
          keyExtractor={(ref) => ref.name}
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="never"
          empty={{ title: type === 'branch' ? 'No branches found' : 'No tags found', icon: type }}
          renderItem={(ref) => (
            <Row
              leading={type}
              title={ref.name}
              subtitle={shortHash(ref.target.hash)}
              onPress={() => onPick({ type, name: ref.name, hash: ref.target.hash })}
            />
          )}
        />
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  sheet: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.lg, paddingTop: space.md },
  controls: { paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.md },
});
