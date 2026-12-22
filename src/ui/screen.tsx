import type { UseQueryResult } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

import { ErrorState, Loading } from './states';
import { MAX_CONTENT_WIDTH, space, useColors } from './theme';

/** Scrolling screen body for details and forms. Handles headers, keyboard, wide displays and refresh. */
export function Screen({ children, onRefresh }: { children: ReactNode; onRefresh?: () => Promise<unknown> }) {
  const colors = useColors();
  const [refreshing, setRefreshing] = useState(false);
  return (
    <KeyboardAwareScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      bottomOffset={space.xl}
      style={{ backgroundColor: colors.background }}
      contentContainerStyle={styles.content}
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
  column: { width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center', gap: space.xl },
});
