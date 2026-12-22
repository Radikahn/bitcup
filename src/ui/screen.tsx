import type { UseQueryResult } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { ACTION_BAR_SPACE } from './action-bar';
import { ErrorState, Loading } from './states';
import { MAX_CONTENT_WIDTH, space, useColors } from './theme';

interface ScreenProps {
  children: ReactNode;
  onRefresh?: () => Promise<unknown>;
  /** An <ActionBar> that stays put while the page scrolls under it. */
  floating?: ReactNode;
}
/** Scrolling screen body for details and forms. Handles headers, keyboard, wide displays and refresh. */
export function Screen({ children, onRefresh, floating }: ScreenProps) {
  const colors = useColors();
  const [refreshing, setRefreshing] = useState(false);
  return (
    // The scroll view has to come first and unwrapped, or iOS doesn't fade content under the header.
    <>
      <KeyboardAwareScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        bottomOffset={space.xl}
        style={{ backgroundColor: colors.background }}
        contentContainerStyle={[styles.content, floating ? styles.underBar : null]}
        refreshControl={
          onRefresh ? (
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void onRefresh().finally(() => setRefreshing(false));
              }}
            />
          ) : undefined
        }>
        <View style={styles.column}>{children}</View>
      </KeyboardAwareScrollView>
      {floating}
    </>
  );
}

/** A Screen driven by one query: shows loading and errors, then `children(data)`. */
export function QueryScreen<T>({ query, children }: { query: Pick<UseQueryResult<T>, 'data' | 'error' | 'isPending' | 'refetch'>; children: (data: T) => ReactNode }) {
  return (
    <Screen onRefresh={query.refetch}>
      {query.data !== undefined ? children(query.data) : query.error ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : <Loading />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  // No flexGrow: with the keyboard up, content as tall as the screen lets a short form scroll out of sight.
  content: { padding: space.lg, paddingBottom: space.xxl },
  underBar: { paddingBottom: ACTION_BAR_SPACE + space.lg },
  column: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center', gap: space.xl },
});
