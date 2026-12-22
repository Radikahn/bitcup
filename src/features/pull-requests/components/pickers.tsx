import { useDeferredValue, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useMembers } from '@/api/members';
import type { Account } from '@/api/models';
import { Avatar, Icon, PagedList, Row, space, TextField } from '@/ui';
import { Sheet } from './sheet';

function SearchField({ label, value, onChange }: { label: string; value: string; onChange: (text: string) => void }) {
  return (
    <View style={styles.search}>
      <TextField label={label} value={value} onChangeText={onChange} autoCapitalize="none" autoCorrect={false} clearButtonMode="while-editing" returnKeyType="search" />
    </View>
  );
}

const selectedMark = <Icon name="check" color="accent" size={18} />;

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
  const members = useMembers(workspace, { all: true });
  const words = useDeferredValue(text).trim().toLowerCase();
  const people = members.items
    .filter(({ user: u }) => u.uuid !== exclude && (!words || u.display_name.toLowerCase().includes(words) || u.nickname?.toLowerCase().includes(words)))
    .sort((a, b) => a.user.display_name.localeCompare(b.user.display_name));
  return (
    <>
      <SearchField label="Find a person" value={text} onChange={setText} />
      <View style={styles.flex}>
        <PagedList
          result={{ ...members, items: people }}
          extraData={selected}
          keyExtractor={(m) => m.user.uuid}
          keyboardShouldPersistTaps="handled"
          empty={{ title: 'Nobody found', icon: 'people' }}
          renderItem={({ user: item }) => {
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
