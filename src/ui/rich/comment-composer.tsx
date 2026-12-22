import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button, TextField } from '../controls';
import { space } from '../theme';

export interface CommentComposerProps {
  initialValue?: string;
  placeholder?: string;
  submitTitle?: string;
  /** Resolve to close and clear; reject to keep the draft and show the error. */
  onSubmit: (markdown: string) => Promise<unknown>;
  onCancel?: () => void;
  autoFocus?: boolean;
}
/** Contract only: the code-rendering feature replaces this body (preview, formatting bar, drafts). */
export function CommentComposer({ initialValue = '', placeholder = 'Write a comment', submitTitle = 'Comment', onSubmit, onCancel, autoFocus }: CommentComposerProps) {
  const [value, setValue] = useState(initialValue);
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true);
    try {
      await onSubmit(value);
      setValue('');
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={styles.box}>
      <TextField label={placeholder} value={value} onChangeText={setValue} multiline autoFocus={autoFocus} />
      <Button title={submitTitle} onPress={() => void submit()} loading={busy} disabled={!value.trim()} />
      {onCancel ? <Button title="Cancel" kind="plain" onPress={onCancel} /> : null}
    </View>
  );
}
const styles = StyleSheet.create({ box: { gap: space.sm } });
