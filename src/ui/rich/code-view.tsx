import { ScrollView } from 'react-native';

import { Text } from '../text';

export interface CodeViewProps {
  code: string;
  /** Used to choose the syntax highlighter. */
  path: string;
  /** 1-based line to scroll to and highlight, e.g. from code search. */
  highlightLine?: number;
}
/** Contract only: the code-rendering feature replaces this body. Fills its parent and scrolls itself. */
export function CodeView({ code }: CodeViewProps) {
  return (
    <ScrollView contentInsetAdjustmentBehavior="automatic">
      <Text variant="mono" selectable>
        {code}
      </Text>
    </ScrollView>
  );
}
