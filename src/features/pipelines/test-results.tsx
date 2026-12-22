import type { QueryKey } from '@tanstack/react-query';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { useApiQuery } from '@/api/hooks';
import { plural } from '@/lib/format';
import { InlineError, Loading, Row, Section, space, Text } from '@/ui';
import { explain } from './errors';
import type { TestCase, TestCaseReason, TestSummary } from './types';

const bad = (c: TestCase) => c.status === 'FAILED' || c.status === 'ERROR';

/** Failed cases with what they printed. Passing ones are only counted. */
export function TestResults({ stepPath, queryKey, summary }: { stepPath: string; queryKey: QueryKey; summary: TestSummary }) {
  const failed = (summary.number_of_failed_test_cases ?? 0) + (summary.number_of_error_test_cases ?? 0);
  const skipped = summary.number_of_skipped_test_cases ?? 0;
  const cases = useApiQuery(
    [...queryKey, 'test-cases'],
    (client, signal) => client.getAll<TestCase>(`${stepPath}/test_reports/test_cases`, { query: { pagelen: 100 }, signal }, 1000),
    { enabled: failed > 0 },
  );
  const counts = [
    `${plural(summary.number_of_successful_test_cases ?? 0, 'test')} passed`,
    failed ? `${failed} failed` : null,
    skipped ? `${skipped} skipped` : null,
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <>
      <Text variant="heading">{counts}</Text>
      {cases.error ? (
        <InlineError error={explain(cases.error)} onRetry={() => void cases.refetch()} />
      ) : failed && !cases.data ? (
        <Loading />
      ) : failed ? (
        <Section title="Failed">
          {cases.data!.filter(bad).map((c) => (
            <FailedCase key={c.uuid} stepPath={stepPath} queryKey={queryKey} testCase={c} />
          ))}
        </Section>
      ) : null}
    </>
  );
}

function FailedCase({ stepPath, queryKey, testCase }: { stepPath: string; queryKey: QueryKey; testCase: TestCase }) {
  const [open, setOpen] = useState(true);
  const reasons = useApiQuery(
    [...queryKey, 'test-cases', testCase.uuid],
    (client, signal) =>
      client.getAll<TestCaseReason>(`${stepPath}${path`/test_reports/test_cases/${testCase.uuid}/test_case_reasons`}`, { signal }),
    { enabled: open },
  );
  const name = testCase.name ?? testCase.fully_qualified_name ?? 'Unnamed test';
  return (
    <View>
      <Row
        leading="declined"
        title={name}
        subtitle={testCase.fully_qualified_name}
        titleLines={4}
        onPress={() => setOpen(!open)}
        accessibilityLabel={`${name}, failed. ${open ? 'Hide' : 'Show'} reason`}
      />
      {open ? (
        <View style={styles.reason}>
          {reasons.error ? (
            <InlineError error={explain(reasons.error)} onRetry={() => void reasons.refetch()} />
          ) : !reasons.data ? (
            <Loading />
          ) : reasons.data.length ? (
            reasons.data.map((r, i) => (
              <Text key={i} variant="mono" selectable>
                {[r.message, r.stack_trace ?? r.output].filter(Boolean).join('\n')}
              </Text>
            ))
          ) : (
            <Text variant="caption" color="textMuted">
              The test tool gave no reason.
            </Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({ reason: { paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.sm } });
