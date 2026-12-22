import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { usePagedQuery } from '@/api/hooks';
import type { Branch, Tag } from '@/api/models';
import { and, quote } from '@/api/query-string';
import { shortHash, timeAgo } from '@/lib/format';
import type { RepoRef } from '@/lib/links';
import { useDebounced } from '@/lib/use-debounced';
import { Button, ChipPicker, Glass, Icon, PagedList, radius, Row, Section, Sheet, space, Text, TextField } from '@/ui';
import { repoKey, repoPath } from '../api';

export interface PickedRef {
  type: 'branch' | 'tag' | 'commit';
  name: string;
  /** The commit it was on when picked. */
  hash: string;
}
type Offer = 'branches' | 'branches and tags' | 'anything';

interface ButtonProps {
  repo: RepoRef;
  /** The chosen branch, tag or hash, as shown on the button. */
  value: string | undefined;
  onSelect: (ref: string) => void;
  /** What the button is for, read by VoiceOver: "Branch or tag", "Base". */
  label?: string;
  branchesOnly?: boolean;
}

/** A button showing the current choice that opens a searchable list of branches and tags. */
export function RefPicker({ repo, value, onSelect, label = 'Branch or tag', branchesOnly }: ButtonProps) {
  const [open, setOpen] = useState(false);
  const shown = value && /^[0-9a-f]{40}$/i.test(value) ? shortHash(value) : (value ?? 'Choose');
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}`}
        accessibilityHint={branchesOnly ? 'Opens the list of branches' : 'Opens the list of branches and tags'}
        onPress={() => setOpen(true)}
        style={styles.place}>
        <Glass interactive style={styles.button}>
          <Icon name="branch" size={16} color="accent" />
          <Text variant="label" numberOfLines={2} ellipsizeMode="middle" style={styles.name}>
            {shown}
          </Text>
          <Icon name="arrowDown" size={12} />
        </Glass>
      </Pressable>
      <RefSheet
        repo={repo}
        visible={open}
        title={label}
        value={value}
        offer={branchesOnly ? 'branches' : 'anything'}
        onPick={(ref) => ref && onSelect(ref.name)}
        onClose={() => setOpen(false)}
      />
    </>
  );
}

interface SheetProps {
  repo: RepoRef;
  visible: boolean;
  title: string;
  value?: string | null;
  /** "Anything" includes a pasted commit hash. */
  offer: Offer;
  /** Offers a first row that picks nothing, for clearing a filter. */
  anyLabel?: string;
  onPick: (ref: PickedRef | null) => void;
  onClose: () => void;
}
/** The list on its own, for screens with their own button. Every branch and tag choice in the app uses it. */
export function RefSheet({ visible, title, onPick, onClose, ...list }: SheetProps) {
  return (
    <Sheet visible={visible} title={title} onClose={onClose}>
      <RefList
        {...list}
        onPick={(ref) => {
          onClose();
          onPick(ref);
        }}
      />
    </Sheet>
  );
}

/** Searches on the server, since a repository can have thousands of branches. */
function RefList({ repo, value, offer, anyLabel, onPick }: Pick<SheetProps, 'repo' | 'value' | 'offer' | 'anyLabel' | 'onPick'>) {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<'branches' | 'tags'>('branches');
  const term = useDebounced(search.trim());
  const refs = usePagedQuery<Branch | Tag>([...repoKey(repo), 'refs', kind], `${repoPath(repo)}/refs/${kind}`, {
    q: and(term && `name ~ ${quote(term)}`),
    sort: '-target.date',
    pagelen: 50,
  });
  const hash = offer === 'anything' && /^[0-9a-f]{7,40}$/i.test(search.trim()) ? search.trim() : null;
  return (
    <PagedList
      result={refs}
      keyboardShouldPersistTaps="handled"
      keyExtractor={(r) => r.name}
      empty={{ title: kind === 'branches' ? 'No branches found' : 'No tags found', icon: kind === 'branches' ? 'branch' : 'tag' }}
      ListHeaderComponent={
        <View style={styles.header}>
          <TextField
            label={offer === 'anything' ? 'Search, or paste a commit hash' : `Search ${offer}`}
            value={search}
            onChangeText={setSearch}
            autoCapitalize="none"
            autoCorrect={false}
          />
          {offer === 'branches' ? null : (
            <ChipPicker
              label="Show"
              value={kind}
              onChange={setKind}
              options={[
                { value: 'branches', label: 'Branches' },
                { value: 'tags', label: 'Tags' },
              ]}
            />
          )}
          {hash ? (
            <Section>
              <Row title={`Use commit ${shortHash(hash)}`} leading="commit" onPress={() => onPick({ type: 'commit', name: hash, hash })} />
            </Section>
          ) : null}
          {anyLabel ? <Button kind="secondary" title={anyLabel} onPress={() => onPick(null)} /> : null}
        </View>
      }
      renderItem={(r) => (
        <Row
          title={r.name}
          subtitle={r.target.date ? `Updated ${timeAgo(r.target.date)}` : undefined}
          leading={kind === 'tags' ? 'tag' : 'branch'}
          trailing={r.name === value ? <Icon name="check" color="accent" /> : undefined}
          accessibilityLabel={r.name === value ? `${r.name}, selected` : r.name}
          onPress={() => onPick({ type: kind === 'tags' ? 'tag' : 'branch', name: r.name, hash: r.target.hash })}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  place: { alignSelf: 'flex-start', maxWidth: '100%' },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 44,
    paddingHorizontal: space.lg,
    paddingVertical: space.sm,
    borderRadius: radius.full,
  },
  name: { flexShrink: 1 },
  header: { padding: space.lg, gap: space.md },
});
