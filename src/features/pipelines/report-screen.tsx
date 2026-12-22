import { Stack, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { StyleSheet, View } from 'react-native';

import { path } from '@/api/client';
import { useApiQuery, usePagedQuery } from '@/api/hooks';
import { duration, fullDate } from '@/lib/format';
import { links, type RepoRef } from '@/lib/links';
import { PagedList, Pill, Row, Section, showError, space, Text, type Tone } from '@/ui';
import { repoKey, repoPath, useRepoRef } from './api';
import { ReportResultPill } from './detail-screen';
import type { Annotation, Report, ReportDatum } from './types';

const severities: Record<NonNullable<Annotation['severity']>, [string, Tone]> = {
  CRITICAL: ['Critical', 'danger'],
  HIGH: ['High', 'danger'],
  MEDIUM: ['Medium', 'warning'],
  LOW: ['Low', 'neutral'],
};

export function ReportScreen() {
  const repo = useRepoRef();
  const { report: id, commit } = useLocalSearchParams<{ report: string; commit: string }>();
  const url = `${repoPath(repo)}${path`/commit/${commit}/reports/${id}`}`;
  const key = [...repoKey('reports', repo), commit, id];
  const report = useApiQuery(key, (client, signal) => client.get<Report>(url, { signal }));
  const annotations = usePagedQuery<Annotation>([...key, 'annotations'], `${url}/annotations`, { pagelen: 100 });

  return (
    <>
      <Stack.Screen options={{ title: report.data?.title ?? 'Report' }} />
      <PagedList
        result={{
          ...annotations,
          // Show the report's own failure here too; an annotation list can't say what went wrong with it.
          isError: annotations.isError || report.isError,
          error: annotations.error ?? report.error,
        } as typeof annotations}
        keyExtractor={(a) => a.uuid}
        renderItem={(a) => <AnnotationRow repo={repo} commit={commit} annotation={a} />}
        empty={{ title: 'No annotations', message: "The tool didn't point at any lines.", icon: 'check' }}
        ListHeaderComponent={report.data ? <Overview report={report.data} /> : null}
      />
    </>
  );
}

/** Reports come from outside tools, so only ordinary web addresses are opened. */
const opener = (url: string | undefined) =>
  url?.startsWith('https://') ? () => void WebBrowser.openBrowserAsync(url).catch((error: unknown) => showError("Couldn't open the page", error)) : undefined;

function Overview({ report }: { report: Report }) {
  const openReport = opener(report.link);
  return (
    <View style={styles.header}>
      {report.result ? <ReportResultPill result={report.result} /> : null}
      {report.details ? <Text>{report.details}</Text> : null}
      {report.data?.length || openReport ? (
        <Section>
          {report.data?.map((datum) => (
            <Datum key={datum.title} datum={datum} />
          ))}
          {openReport ? <Row title="Open full report" leading="external" onPress={openReport} /> : null}
        </Section>
      ) : null}
    </View>
  );
}

export function datumText({ type, value }: ReportDatum): string {
  if (typeof value === 'object') return value.text ?? value.href ?? '';
  if (type === 'BOOLEAN') return value ? 'Yes' : 'No';
  if (type === 'PERCENTAGE') return `${value}%`;
  if (type === 'DURATION') return duration(Number(value) / 1000); // milliseconds
  if (type === 'DATE') return fullDate(new Date(value as number).toISOString());
  return String(value);
}

function Datum({ datum }: { datum: ReportDatum }) {
  const href = typeof datum.value === 'object' ? datum.value.href : undefined;
  return (
    <Row
      title={datum.title}
      trailing={datumText(datum)}
      onPress={opener(href)}
    />
  );
}

function AnnotationRow({ repo, commit, annotation }: { repo: RepoRef; commit: string; annotation: Annotation }) {
  const { path: file, line, severity, summary, details } = annotation;
  const where = file ? `${file}${line ? `:${line}` : ''}` : '';
  const look = severity && severities[severity];
  return (
    <Row
      title={summary ?? 'Annotation'}
      titleLines={4}
      subtitle={[where, details].filter(Boolean).join('\n')}
      trailing={look ? <Pill label={look[0]} tone={look[1]} /> : undefined}
      href={file ? links.file(repo, file, commit, line || undefined) : undefined}
    />
  );
}

const styles = StyleSheet.create({ header: { padding: space.lg, gap: space.md } });
