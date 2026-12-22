import { Icon, Row, Text } from '@/ui';

/** A row that copies `text` when pressed. Pass `copied` from useCopy to confirm it happened. */
export function CopyRow({ title, text, copied, onCopy }: { title: string; text: string; copied: boolean; onCopy: () => void }) {
  return (
    <Row
      title={title}
      subtitle={
        <Text variant="mono" color="textMuted" numberOfLines={3}>
          {text}
        </Text>
      }
      trailing={
        copied ? (
          <Text variant="caption" color="success">
            Copied
          </Text>
        ) : (
          <Icon name="copy" size={18} />
        )
      }
      onPress={onCopy}
      accessibilityLabel={copied ? `${title}, copied` : `Copy ${title}`}
    />
  );
}
