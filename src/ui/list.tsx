import { FlashList, type FlashListProps } from '@shopify/flash-list';
import { Link, type Href } from 'expo-router';
import { isValidElement, useState, type ReactElement, type ReactNode } from 'react';
import { Pressable, RefreshControl, StyleSheet, useWindowDimensions, View } from 'react-native';

import type { PagedResult } from '@/api/hooks';
import { Glass } from './glass';
import { Icon, type IconName } from './icon';
import { EmptyState, ErrorState, InlineError, Loading } from './states';
import { Text } from './text';
import { MAX_CONTENT_WIDTH, radius, space, useColors } from './theme';

interface RowProps {
  title: ReactNode;
  /** Empty strings are skipped, so API descriptions can be passed straight in. */
  subtitle?: ReactNode;
  /** Left slot: an icon name or any element such as <Avatar>. */
  leading?: IconName | ReactElement;
  /** Right slot, before the chevron: a <Pill>, count or date. */
  trailing?: ReactNode;
  /** Extra line(s) under the subtitle. */
  children?: ReactNode;
  href?: Href;
  onPress?: () => void;
  onLongPress?: () => void;
  /** Lines before the title truncates. */
  titleLines?: number;
  accessibilityLabel?: string;
}
/** The standard tappable list row. Give it `href` for navigation or `onPress` for actions. */
export function Row({ title, subtitle, leading, trailing, children, href, onPress, onLongPress, titleLines = 2, accessibilityLabel }: RowProps) {
  const colors = useColors();
  const interactive = !!(href || onPress || onLongPress);
  // At the accessibility text sizes a right-hand column leaves a title a few letters per line, so the
  // row stacks and nothing is cut off.
  const large = useWindowDimensions().fontScale > 1.5;
  // A tick or chevron is small at every size, and reads as part of the row's edge, not its text.
  const mark = isValidElement(trailing) && trailing.type === Icon;
  // The visual styles sit on an inner View because Link asChild drops a Pressable's style function.
  const content = (pressed: boolean) => (
    <View style={[styles.row, pressed && { backgroundColor: colors.accentSoft }]}>
      {typeof leading === 'string' ? <Icon name={leading} color={leading === 'error' ? 'warning' : 'accent'} /> : leading}
      <View style={large ? styles.stacked : styles.inline}>
        {/* A plain row reads its text as one element and leaves any buttons beside it reachable. */}
        <View
          style={large ? styles.rowTextStacked : styles.rowText}
          accessible={interactive ? undefined : true}
          accessibilityLabel={interactive ? undefined : accessibilityLabel}>
          {typeof title === 'string' ? (
            <Text variant="label" numberOfLines={large ? undefined : titleLines}>
              {title}
            </Text>
          ) : (
            title
          )}
          {typeof subtitle === 'string' && subtitle !== '' ? (
            <Text variant="caption" color="textMuted" numberOfLines={large ? undefined : 2}>
              {subtitle}
            </Text>
          ) : (
            subtitle || null
          )}
          {children}
        </View>
        {typeof trailing === 'string' ? (
          <Text variant="caption" color="textMuted">
            {trailing}
          </Text>
        ) : trailing && !mark ? (
          // Pills align themselves to the top of their parent; the wrapper lets the row centre them.
          <View>{trailing}</View>
        ) : null}
      </View>
      {mark ? trailing : null}
      {href ? <Icon name="chevron" size={13} /> : null}
    </View>
  );
  // No disabled Pressable here: VoiceOver would call plain information "dimmed".
  if (!interactive) return content(false);
  const body = (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole={href ? 'link' : onPress ? 'button' : undefined}
      accessibilityLabel={accessibilityLabel}>
      {({ pressed }) => content(pressed)}
    </Pressable>
  );
  return href ? (
    <Link href={href} asChild>
      {body}
    </Link>
  ) : (
    body
  );
}

/** Rounded group of rows with separators and an optional heading, for detail and settings screens. */
export function Section({ title, footer, action, children }: { title?: string; footer?: string; action?: ReactNode; children: ReactNode }) {
  const colors = useColors();
  // Beside a button, a heading gets two letters per line at the accessibility text sizes.
  const stacked = useWindowDimensions().fontScale > 1.5;
  const items = (Array.isArray(children) ? children.flat() : [children]).filter((c) => c !== null && c !== undefined && c !== false);
  return (
    <View style={styles.section}>
      {title || action ? (
        <View style={[styles.sectionHeader, stacked && styles.sectionHeaderStacked]}>
          <Text variant="heading" accessibilityRole="header" style={!stacked && styles.flex}>
            {title}
          </Text>
          {action}
        </View>
      ) : null}
      <Glass>
        <View style={styles.card}>
          {items.map((child, i) => (
            <View key={i} style={i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }}>
              {child}
            </View>
          ))}
        </View>
      </Glass>
      {footer ? (
        <Text variant="caption" color="textMuted" style={styles.footer}>
          {footer}
        </Text>
      ) : null}
    </View>
  );
}

interface PagedListProps<T> extends Omit<FlashListProps<T>, 'data' | 'renderItem'> {
  result: PagedResult<T>;
  renderItem: (item: T) => ReactElement;
  keyExtractor: (item: T) => string;
  empty: { title: string; message?: string; icon?: IconName };
}
/** Full-screen list over usePagedQuery: loading, empty, error, pull to refresh and paging included. */
export function PagedList<T>({ result, renderItem, empty, ListFooterComponent: Footer, ...props }: PagedListProps<T>) {
  const colors = useColors();
  // Only for pulls: iOS leaves the spinner stuck if a background refetch toggles it while the list is off screen.
  const [refreshing, setRefreshing] = useState(false);
  const header = props.ListHeaderComponent;
  return (
    <FlashList
      contentInsetAdjustmentBehavior="automatic"
      style={{ backgroundColor: colors.background }}
      // On by default, it hides the header under the navigation bar when a row is added at the top.
      maintainVisibleContentPosition={{ disabled: true }}
      {...props}
      data={result.items}
      ListHeaderComponent={isValidElement(header) ? <View style={styles.column}>{header}</View> : header}
      // On wide displays rows keep to the same column as `Screen`. Each is bounded on its own, so the
      // whole width still scrolls, and sheets narrower than the window come out right.
      renderItem={({ item, index }) => (
        <ListPane first={index === 0} last={index === result.items.length - 1}>
          {renderItem(item)}
        </ListPane>
      )}
      ItemSeparatorComponent={PaneSeparator}
      onEndReached={() => {
        if (result.hasNextPage && !result.isFetchingNextPage && !result.isFetchNextPageError) void result.fetchNextPage();
      }}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            setRefreshing(true);
            void result.refetch().finally(() => setRefreshing(false));
          }}
        />
      }
      ListEmptyComponent={
        result.isPending ? <Loading /> : result.isError ? <ErrorState error={result.error} onRetry={() => void result.refetch()} /> : <EmptyState {...empty} />
      }
      ListFooterComponent={
        <View style={styles.column}>
          {result.isFetchingNextPage ? (
            <Loading />
          ) : result.isError && result.items.length ? (
            <InlineError error={result.error} onRetry={() => void (result.isFetchNextPageError ? result.fetchNextPage() : result.refetch())} />
          ) : null}
          {!Footer || isValidElement(Footer) ? Footer : <Footer />}
        </View>
      }
    />
  );
}

export function Separator() {
  const colors = useColors();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border }} />;
}

/**
 * One row's share of the pane that a long list sits on. Rows are recycled, so they can't share one sheet
 * of glass, and a sheet each is slow to scroll. Over a flat page glass has nothing to bend, so a flat
 * pane in its colour looks the same.
 */
export function ListPane({ first, last, children }: { first: boolean; last: boolean; children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={styles.gutter}>
      <View style={[styles.pane, { backgroundColor: colors.pane, borderColor: colors.rim }, first && styles.first, last && styles.last]}>{children}</View>
    </View>
  );
}

export const PaneSeparator = () => (
  <View style={styles.gutter}>
    <Separator />
  </View>
);

const styles = StyleSheet.create({
  flex: { flex: 1 },
  // Room for the margins too, which rows and headers add inside, so panes line up with the cards of a `Screen`.
  column: { width: '100%', maxWidth: MAX_CONTENT_WIDTH + 2 * space.lg, alignSelf: 'center' },
  gutter: { width: '100%', maxWidth: MAX_CONTENT_WIDTH + 2 * space.lg, alignSelf: 'center', paddingHorizontal: space.lg },
  pane: { overflow: 'hidden', borderCurve: 'continuous', borderLeftWidth: StyleSheet.hairlineWidth, borderRightWidth: StyleSheet.hairlineWidth },
  first: { borderTopWidth: StyleSheet.hairlineWidth, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  last: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 56 },
  inline: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.md },
  stacked: { flex: 1, alignItems: 'flex-start', gap: space.xs },
  rowText: { flex: 1, gap: 2 },
  rowTextStacked: { alignSelf: 'stretch', gap: 2 },
  section: { gap: space.sm },
  sectionHeader: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.xs, minHeight: 28 },
  sectionHeaderStacked: { flexDirection: 'column', alignItems: 'flex-start' },
  // Clips pressed rows to the glass, which can't clip its own content.
  card: { borderRadius: radius.lg, borderCurve: 'continuous', overflow: 'hidden' },
  footer: { paddingHorizontal: space.xs },
});
