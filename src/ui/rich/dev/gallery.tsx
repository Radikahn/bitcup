import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Modal } from 'react-native';

import { showError } from '../../controls';
import { Row, Section } from '../../list';
import { Screen } from '../../screen';
import { CodeView, CommentComposer, CommentThread, DiffView, Markdown, setTask } from '..';
import { parseDiff } from '../diff/parse';
import { bigCode, bigDiff, longDiff, me, minifiedCode, SAMPLE_COMMENTS, SAMPLE_DIFF, SAMPLE_MARKDOWN, SAMPLE_THREAD } from './samples';

const repo = { workspace: 'northwind', repo: 'storefront-web', ref: 'main' };
const wait = () => new Promise((resolve) => setTimeout(resolve, 600));
const SCREENS = ['diff', 'big-diff', 'diff-file', 'long-diff', 'code', 'code-line', 'minified', 'markdown', 'thread', 'composer', 'composer-modal'] as const;

/** Every component with awkward content: `bitcup://dev/rendering?show=diff`. */
export default function Gallery() {
  const { show } = useLocalSearchParams<{ show?: string }>();
  const router = useRouter();
  return (
    <>
      <Stack.Screen options={{ title: show ?? 'Rendering' }} />
      {show ? (
        <Sample key={show} name={show} />
      ) : (
        <Screen>
          <Section title="Samples">
            {SCREENS.map((name) => (
              <Row key={name} title={name} onPress={() => router.push(`/dev/rendering?show=${name}`)} />
            ))}
          </Section>
        </Screen>
      )}
    </>
  );
}

function Sample({ name }: { name: string }) {
  switch (name) {
    case 'diff':
      return (
        <DiffView
          diff={SAMPLE_DIFF}
          comments={SAMPLE_COMMENTS}
          onPressLine={(anchor) => Alert.alert('Line', JSON.stringify(anchor))}
          onRefresh={wait}
          renderThread={(thread) => <CommentThread thread={thread} currentUserUuid={me.uuid} repo={repo} onReply={wait} onEdit={wait} onDelete={wait} onSetResolved={wait} onCreateTask={() => {}} />}
        />
      );
    case 'big-diff':
      return <Timed make={bigDiff} parse={parseDiff} render={(diff) => <DiffView diff={diff} onPressLine={() => {}} />} />;
    case 'diff-file':
      return <DiffView diff={bigDiff()} initialPath="src/module-30/total.ts" />;
    case 'long-diff':
      return <Timed make={longDiff} parse={parseDiff} render={(diff) => <DiffView diff={diff} onPressLine={() => {}} />} />;
    case 'code':
      return <Timed make={bigCode} render={(code) => <CodeView code={code} path="total.ts" />} />;
    case 'code-line':
      return <Timed make={bigCode} render={(code) => <CodeView code={code} path="total.ts" highlightLine={12_345} />} />;
    case 'minified':
      return <Timed make={minifiedCode} render={(code) => <CodeView code={code} path="app.min.js" />} />;
    case 'markdown':
      return <MarkdownSample />;
    case 'thread':
      return (
        <Screen>
          <CommentThread
            thread={SAMPLE_THREAD}
            currentUserUuid={me.uuid}
            repo={repo}
            onReply={wait}
            onEdit={async () => {
              await wait();
              throw new Error('This always fails, to show that the draft stays.');
            }}
            onDelete={wait}
            onSetResolved={wait}
            onCreateTask={() => showError('Create task', new Error('Handled by the caller.'))}
          />
        </Screen>
      );
    case 'composer-modal':
      return (
        <Modal animationType="slide" presentationStyle="pageSheet">
          <Screen>
            <CommentComposer autoFocus onSubmit={wait} onCancel={() => {}} repo={repo} />
          </Screen>
        </Modal>
      );
    default:
      return (
        <Screen>
          <CommentComposer onSubmit={wait} onCancel={() => {}} suggestion="const a = 1;" repo={repo} />
        </Screen>
      );
  }
}

function MarkdownSample() {
  const [source, setSource] = useState(SAMPLE_MARKDOWN);
  return (
    <Screen>
      <Markdown content={source} repo={repo} onToggleTask={(i, checked) => setSource(setTask(source, i, checked))} />
    </Screen>
  );
}

/**
 * Shows in the title how long parsing takes on its own, how long after mounting the component is done
 * with its work, the longest stall of the JS thread while opening, and the longest in the last three
 * seconds. Milliseconds.
 */
function Timed({ make, parse, render }: { make: () => string; parse?: (value: string) => unknown; render: (value: string) => React.ReactElement }) {
  const [value] = useState(make);
  const [mounted, setMounted] = useState(false);
  const [report, setReport] = useState('Measuring');
  useEffect(() => {
    let frame = 0;
    // Lets the push animation finish, so only the component is measured.
    const timer = setTimeout(() => {
      const before = performance.now();
      parse?.(value);
      const start = performance.now();
      const parsed = parse ? `parse ${(start - before).toFixed(0)}, ` : '';
      let ready = 0;
      let opening = 0;
      let last = start;
      let since = start;
      let longest = 0;
      let frames = 0;
      const tick = () => {
        const now = performance.now();
        longest = Math.max(longest, now - last);
        // A missed frame means it was still busy.
        if (!opening && now - last > 20) ready = now - start;
        last = now;
        frames++;
        if (now - since > 3_000) {
          opening ||= longest;
          setReport(`${parsed}ready ${ready.toFixed(0)}, ${opening.toFixed(0)}/${longest.toFixed(0)}, ${(frames / 3).toFixed(0)} fps`);
          since = now;
          longest = 0;
          frames = 0;
        }
        frame = requestAnimationFrame(tick);
      };
      setMounted(true);
      frame = requestAnimationFrame(tick);
    }, 1_000);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [value, parse]);
  return (
    <>
      <Stack.Screen options={{ title: report }} />
      {mounted ? render(value) : null}
    </>
  );
}
