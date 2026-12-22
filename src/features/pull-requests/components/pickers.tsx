import { FlashList } from '@shopify/flash-list';
import { useDeferredValue, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { Account } from '@/api/models';
import { timeAgo } from '@/lib/format';
import { Avatar, EmptyState, ErrorState, Icon, Loading, PagedList, Row, Separator, space, TextField } from '@/ui';
import { useBranchSearch, useMembers, type RepoCoords } from '../queries';
import { Sheet } from './sheet';

function SearchField({ label, value, onChange }: { label: string; value: string; onChange: (text: string) => void }) {
  return (
    <View style={styles.search}>
      <TextField label={label} value={value} onChangeText={onChange} autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" returnKeyType="search" />
    </View>
  );
}

function useDebounced(value: string, ms = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

const selectedMark = <Icon name="check" color="accent" size={18} />;

interface BranchPickerProps {
  repo: RepoCoords;
  visible: boolean;
  title: string;
  selected: string | null;
  onSelect: (branch: string) => void;
  onClose: () => void;
}
/** Searches on the server, since a repository can have thousands of branches. */
export function BranchPicker(props: BranchPickerProps) {
  return (
    <Sheet visible={props.visible} title={props.title} onClose={props.onClose}>
      <BranchList {...props} />
    </Sheet>
  );
}
function BranchList({ repo, selected, onSelect, onClose }: BranchPickerProps) {
  const [text, setText] = useState('');
  const branches = useBranchSearch(repo, useDebounced(text));
  return (
    <>
      <SearchField label="Find a branch" value={text} onChange={setText} />
      <View style={styles.flex}>
        <PagedList
          result={branches}
          keyExtractor={(b) => b.name}
          keyboardShouldPersistTaps="handled"
          empty={{ title: 'No branches found', icon: 'branch' }}
          renderItem={(b) => (
            <Row
              title={b.name}
              subtitle={`Updated ${timeAgo(b.target.date)}`}
              leading="branch"
              trailing={b.name === selected ? selectedMark : undefined}
              onPress={() => {
                onSelect(b.name);
                onClose();
              }}
            />
          )}
        />
      </View>
    </>
  );
}

interface PeoplePickerProps {
  workspace: string;
  visible: boolean;
  title: string;
  selected: Account[];
  /** Left out of the list, such as the author when choosing reviewers. */
  exclude?: string;
  onToggle: (account: Account) => void;
  onClose: () => void;
}
export function PeoplePicker(props: PeoplePickerProps) {
  return (
    <Sheet visible={props.visible} title={props.title} onClose={props.onClose}>
      <PeopleList {...props} />
    </Sheet>
  );
}
function PeopleList({ workspace, selected, exclude, onToggle }: PeoplePickerProps) {
  const [text, setText] = useState('');
  const members = useMembers(workspace);
  const words = useDeferredValue(text).trim().toLowerCase();
  const people = members.data?.filter(
    (m) => m.uuid !== exclude && (!words || m.display_name.toLowerCase().includes(words) || m.nickname?.toLowerCase().includes(words)),
  );
  return (
    <>
      <SearchField label="Find a person" value={text} onChange={setText} />
      <View style={styles.flex}>
        <FlashList
          data={people ?? []}
          extraData={selected}
          keyExtractor={(m) => m.uuid}
          keyboardShouldPersistTaps="handled"
          ItemSeparatorComponent={Separator}
          ListEmptyComponent={
            members.isError ? <ErrorState error={members.error} onRetry={() => void members.refetch()} /> : people ? <EmptyState title="Nobody found" icon="people" /> : <Loading />
          }
          renderItem={({ item }) => {
            const isSelected = selected.some((s) => s.uuid === item.uuid);
            return (
              <Row
                title={item.display_name}
                leading={<Avatar account={item} />}
                trailing={isSelected ? selectedMark : undefined}
                accessibilityLabel={`${item.display_name}${isSelected ? ', selected' : ''}`}
                onPress={() => onToggle(item)}
              />
            );
          }}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 }, search: { padding: space.lg } });
