import { timeAgo } from '@/lib/format';
import { links, type RepoRef } from '@/lib/links';
import { Row, Text } from '@/ui';
import { definitionLabel, elapsed, refLabel, triggerLabel } from './describe';
import { describeStatus } from './status';
import { StatusMark } from './status-pill';
import type { Pipeline } from './types';

/** One run in any list. `showRepo` for lists that span repositories. */
export function PipelineRow({ repo, pipeline, showRepo }: { repo: RepoRef; pipeline: Pipeline; showRepo?: boolean }) {
  const status = describeStatus(pipeline.state).label;
  const ref = refLabel(pipeline.target);
  const author = pipeline.creator?.display_name ?? 'Former user';
  const time = elapsed(pipeline);
  const about = [triggerLabel(pipeline), author, timeAgo(pipeline.created_on), time].filter(Boolean).join(' · ');
  const definition = definitionLabel(pipeline.target);
  return (
    <Row
      leading={<StatusMark state={pipeline.state} />}
      title={`${showRepo ? `${repo.repo} ` : ''}#${pipeline.build_number} ${ref}`}
      subtitle={about}
      trailing={
        <Text variant="caption" color="textMuted">
          {status}
        </Text>
      }
      href={links.pipeline(repo, pipeline.uuid)}
      accessibilityLabel={[showRepo ? repo.repo : null, `Pipeline ${pipeline.build_number}`, status, ref, definition, about].filter(Boolean).join(', ')}>
      {pipeline.target.selector?.type === 'custom' ? (
        <Text variant="caption" color="textMuted">
          {definition}
        </Text>
      ) : null}
    </Row>
  );
}
