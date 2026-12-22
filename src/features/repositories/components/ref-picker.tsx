import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { usePagedQuery } from '@/api/hooks';
import type { Branch, Tag } from '@/api/models';
import { and, quote } from '@/api/query-string';
import { shortHash } from '@/lib/format';
import type { RepoRef } from '@/lib/links';
import { useDebounced } from '@/lib/use-debounced';
import { ChipPicker, Icon, PagedList, radius, Row, space, Text, TextField, useColors } from '@/ui';
import { repoKey, repoPath } from '../api';
import { Sheet } from './sheet';

interface Props {
  repo: RepoRef;
  /** The chosen branch, tag or hash, as shown on the button. */
  value: string | undefined;
  onSelect: (ref: string) => void;
  /** What the button is for, read by VoiceOver: "Branch or tag", "Base". */
  label?: string;
  branchesOnly?: boolean;
}

/** A button showing the current ref that opens a searchable list of branches and tags. */
export function RefPicker({ repo, value, onSelect, label = 'Branch or tag', branchesOnly }: Props) {
  const colors = useColors();
  const [open, setOpen] = useState(false);
  const shown = value && /^[0-9a-f]{40}$/i.test(value) ? shortHash(value) : (value ?? 'Choose');
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}`}
        accessibilityHint="Opens the list of refs"
        onPress={() => setOpen(true)}
        style={[styles.button, { backgroundColor: colors.surfaceRaised }]}>
        <Icon name="branch" size={16} color="text" />
        <Text variant="label" numberOfLines={1} ellipsizeMode="middle" style={styles.name}>
          {shown}
        </Text>
        <Icon name="chevron" size={12} />
      </Pressable>
      <Sheet visible={open} title={label} onClose={() => setOpen(false)}>
        <RefList
          repo={repo}
          value={value}
          branchesOnly={branchesOnly}
          onSelect={(ref) => {
            setOpen(false);
            onSelect(ref);
          }}
        />
      </Sheet>
    </>
  );
}

function RefList({ repo, value, onSelect, branchesOnly }: Pick<Props, 'repo' | 'value' | 'onSelect' | 'branchesOnly'>) {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<'branches' | 'tags'>('branches');
  const term = useDebounced(search.trim());
  const refs = usePagedQuery<Branch | Tag>([...repoKey(repo), 'refs', kind], `${repoPath(repo)}/refs/${kind}`, {
    q: and(term && `name ~ ${quote(term)}`),
    sort: '-target.date',
    pagelen: 50,
  });
  const hash = !branchesOnly && /^[0-9a-f]{7,40}$/i.test(search.trim()) ? search.trim() : null;
  return (
    <PagedList
      result={refs}
      keyboardShouldPersistTaps="handled"
      keyExtractor={(r) => r.name}
      empty={{ title: kind === 'branches' ? 'No branches found' : 'No tags found', icon: kind === 'branches' ? 'branch' : 'tag' }}
      ListHeaderComponent={
        <View style={styles.header}>
          <TextField
            label={branchesOnly ? 'Search branches' : 'Search, or paste a commit hash'}
            value={search}
            onChangeText={setSearch}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {branchesOnly ? null : (
            <ChipPicker
              label="Ref type"
              value={kind}
              onChange={setKind}
              options={[
                { value: 'branches', label: 'Branches' },
                { value: 'tags', label: 'Tags' },
              ]}
            />
          )}
          {hash ? <Row title={`Use commit ${shortHash(hash)}`} leading="commit" onPress={() => onSelect(hash)} /> : null}
        </View>
      }
      renderItem={(r) => (
        <Row
          title={r.name}
          leading={r.type === 'tag' ? 'tag' : 'branch'}
          trailing={r.name === value ? <Icon name="check" color="accent" /> : undefined}
          accessibilityLabel={r.name === value ? `${r.name}, selected` : r.name}
          onPress={() => onSelect(r.name)}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: space.sm,
    minHeight: 44,
    maxWidth: '100%',
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    borderCurve: 'continuous',
  },
  name: { flexShrink: 1 },
  header: { padding: space.lg, gap: space.md },
});
