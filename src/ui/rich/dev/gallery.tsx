import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { showError } from '../../controls';
import { Row, Section } from '../../list';
import { Screen } from '../../screen';
import { CodeView, CommentComposer, CommentThread, DiffView, Markdown, setTask } from '..';
import { bigCode, bigDiff, longDiff, me, minifiedCode, SAMPLE_COMMENTS, SAMPLE_DIFF, SAMPLE_MARKDOWN, SAMPLE_THREAD } from './samples';

const repo = { workspace: 'northwind', repo: 'storefront-web', ref: 'main' };
const wait = () => new Promise((resolve) => setTimeout(resolve, 600));
const SCREENS = ['diff', 'big-diff', 'long-diff', 'code', 'code-line', 'minified', 'markdown', 'thread', 'composer'] as const;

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
      return <Timed make={bigDiff} render={(diff) => <DiffView diff={diff} onPressLine={() => {}} />} />;
    case 'long-diff':
      return <Timed make={longDiff} render={(diff) => <DiffView diff={diff} onPressLine={() => {}} />} />;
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

/** Logs how long content takes from mounting to the first frame that shows it, and the longest stall of the JS thread. */
function Timed({ make, render }: { make: () => string; render: (value: string) => React.ReactElement }) {
  const [value] = useState(make);
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    // Lets the push animation finish, so only the component is measured.
    const timer = setTimeout(() => {
      const start = performance.now();
      let last = start;
      let longest = 0;
      let frames = 0;
      let first = 0;
      const tick = () => {
        const now = performance.now();
        longest = Math.max(longest, now - last);
        last = now;
        frames++;
        if (frames === 2) first = now - start;
        if (now - start < 2_000) requestAnimationFrame(tick);
        else console.log(`[rendering] ${value.length} chars: first frame ${first.toFixed(0)} ms, longest stall ${longest.toFixed(0)} ms, ${frames} frames in 2 s`);
      };
      setMounted(true);
      requestAnimationFrame(tick);
    }, 1_000);
    return () => clearTimeout(timer);
  }, [value]);
  return mounted ? render(value) : null;
}
