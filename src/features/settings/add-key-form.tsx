import { Screen, Button, confirm, TextField } from '@/ui';
import { Note, useGuardedText } from './components';
import { isPrivateKey, publicKeyProblem, sshFingerprint } from './public-keys';

/** Shared by access keys and personal SSH and GPG keys. */
export function AddKeyForm({
  kind,
  note,
  consequence,
  loading,
  onAdd,
}: {
  kind: 'ssh' | 'gpg';
  note: string;
  /** What the key will be able to do, for the confirmation. */
  consequence: string;
  loading: boolean;
  onAdd: (values: { label: string; key: string }) => void;
}) {
  const label = useGuardedText();
  const key = useGuardedText();
  const problem = key.value ? publicKeyProblem(key.value, kind) : null;
  const submit = async () => {
    const value = key.value.trim();
    // Last line of defence before anything is sent.
    if (isPrivateKey(value) || isPrivateKey(label.value) || publicKeyProblem(value, kind)) return;
    const fingerprint = kind === 'ssh' ? `\n\n${sshFingerprint(value)}` : '';
    if (await confirm({ title: `Add ${label.value.trim() ? `“${label.value.trim()}”` : 'this key'}?`, message: consequence + fingerprint, action: 'Add key' })) {
      onAdd({ label: label.value.trim(), key: value });
    }
  };
  return (
    <Screen>
      <Note>{note}</Note>
      <TextField label="Name" placeholder={kind === 'ssh' ? 'Build server' : 'Work laptop'} {...label} />
      <TextField
        label="Public key"
        placeholder={kind === 'ssh' ? 'ssh-ed25519 AAAA…' : '-----BEGIN PGP PUBLIC KEY BLOCK-----'}
        {...key}
        error={key.error ?? problem ?? undefined}
        multiline
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
      />
      <Button title="Add key" loading={loading} disabled={!key.value.trim() || !!problem} onPress={() => void submit()} />
    </Screen>
  );
}
