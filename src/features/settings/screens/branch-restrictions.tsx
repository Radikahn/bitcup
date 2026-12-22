import { router, Stack } from 'expo-router';
import { View } from 'react-native';

import { usePagedQuery, type PagedResult } from '@/api/hooks';
import { Button, Row, space, Text } from '@/ui';
import { AdminList, Note } from '../components';
import { branchLabel, restrictionKind, restrictionSummary, type Restriction } from '../restrictions';
import { apiPath, scopeKey, settingsHref, useScope } from '../scope';

type Item = { heading: string } | Restriction;

/** Rules under a heading per branch pattern or type. */
export function groupByBranch(rules: Restriction[]): Item[] {
  const groups = new Map<string, Restriction[]>();
  for (const rule of rules) groups.set(branchLabel(rule), [...(groups.get(branchLabel(rule)) ?? []), rule]);
  return [...groups].sort(([a], [b]) => a.localeCompare(b)).flatMap(([heading, items]) => [{ heading }, ...items]);
}

export default function BranchRestrictions() {
  const scope = useScope();
  const result = usePagedQuery<Restriction>(['branch-restrictions', ...scopeKey(scope)], `${apiPath(scope)}/branch-restrictions`, { pagelen: 100 });
  const items = groupByBranch(result.items);
  const checksOnlyWarn = result.items.some((r) => restrictionKind(r.kind).mergeCheck) && !result.items.some((r) => r.kind === 'enforce_merge_checks');
  return (
    <>
      <Stack.Screen options={{ title: 'Branch restrictions' }} />
      <AdminList<Item>
        scope={scope}
        result={{ ...result, items } as unknown as PagedResult<Item>}
        keyExtractor={(item) => ('heading' in item ? `heading-${item.heading}` : String(item.id))}
        empty={{ title: 'No restrictions', message: 'Anyone with write access can push, delete and merge.', icon: 'lock' }}
        header={
          <>
            <Button title="Add restriction" icon="add" onPress={() => router.push(settingsHref(scope, 'branch-restrictions/new'))} />
            {checksOnlyWarn ? (
              <Note tone="warning">Merge checks here only warn. Blocking merges needs “Block merging until checks pass”, a Premium feature.</Note>
            ) : null}
          </>
        }
        renderItem={(item) =>
          'heading' in item ? (
            <View style={{ padding: space.lg, paddingBottom: space.sm }}>
              <Text variant="heading" accessibilityRole="header">
                {item.heading}
              </Text>
            </View>
          ) : (
            <Row title={restrictionKind(item.kind).title} subtitle={restrictionSummary(item)} href={settingsHref(scope, `branch-restrictions/${item.id}`)} />
          )
        }
      />
    </>
  );
}
