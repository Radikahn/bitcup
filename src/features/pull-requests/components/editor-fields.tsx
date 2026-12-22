import { useState } from 'react';

import type { Account } from '@/api/models';
import { RefSheet } from '@/features/repositories/components/ref-picker';
import { Avatar, Button, Icon, Row, Section } from '@/ui';
import type { RepoCoords } from '../queries';
import { PeoplePicker } from './pickers';

/** A row showing the chosen branch that opens the branch search. */
export function BranchField({ repo, label, value, onChange }: { repo: RepoCoords; label: string; value: string | null; onChange: (branch: string) => void }) {
  const [picking, setPicking] = useState(false);
  return (
    <>
      <Row leading="branch" title={value ?? 'Choose a branch'} subtitle={label} accessibilityLabel={`${label}: ${value ?? 'not chosen'}`} trailing={<Icon name="chevron" size={13} />} onPress={() => setPicking(true)} />
      <RefSheet repo={repo} visible={picking} title={label} value={value} offer="branches" onPick={(ref) => ref && onChange(ref.name)} onClose={() => setPicking(false)} />
    </>
  );
}

export function ReviewersField({ workspace, authorUuid, value, onChange, footer }: { workspace: string; authorUuid?: string; value: Account[]; onChange: (reviewers: Account[]) => void; footer?: string }) {
  const [picking, setPicking] = useState(false);
  const toggle = (account: Account) => onChange(value.some((r) => r.uuid === account.uuid) ? value.filter((r) => r.uuid !== account.uuid) : [...value, account]);
  return (
    <>
      <Section title="Reviewers" footer={footer}>
        {value.map((r) => (
          <Row
            key={r.uuid}
            leading={<Avatar account={r} />}
            title={r.display_name}
            accessibilityLabel={`${r.display_name}. Remove from reviewers`}
            trailing={<Icon name="close" size={16} />}
            onPress={() => toggle(r)}
          />
        ))}
        <Button kind="plain" icon="add" title="Choose reviewers" onPress={() => setPicking(true)} />
      </Section>
      <PeoplePicker workspace={workspace} visible={picking} title="Reviewers" selected={value} exclude={authorUuid} onToggle={toggle} onClose={() => setPicking(false)} />
    </>
  );
}
