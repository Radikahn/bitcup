import { clientWith, mockClient } from '@/test-utils';
import { applySgr, parseAnsiLine } from '../log/ansi';
import { fetchLog, noLog, utf8Length } from '../log/fetch-log';
import { appendToLog, emptyLog, logLines, logText } from '../log/log-buffer';
import { markMatches } from '../log/log-view';
import type { Pipeline, Step } from '../types';

const ESC = '\x1b';

test('colours and weight become spans, and the escapes disappear', () => {
  const { spans, text } = parseAnsiLine(`${ESC}[1;31mFAIL${ESC}[0m in ${ESC}[92mmain${ESC}[39m.ts`);
  expect(text).toBe('FAIL in main.ts');
  expect(spans).toEqual([
    { text: 'FAIL', bold: true, fg: 1 },
    { text: ' in ' },
    { text: 'main', fg: 2 },
    { text: '.ts' },
  ]);
});

test('256 and true colour fall back to the nearest basic colour', () => {
  expect(applySgr({}, '38;5;196')).toEqual({ fg: 1 });
  expect(applySgr({}, '38;5;244')).toEqual({ fg: 7 });
  expect(applySgr({}, '48;2;0;200;0;4')).toEqual({ bg: 2, underline: true });
});

test('cursor movement and titles are dropped, and a carriage return rewrites the line', () => {
  expect(parseAnsiLine(`${ESC}[2K${ESC}]0;title\x07ready`).text).toBe('ready');
  expect(parseAnsiLine('10%\r55%\r100%').text).toBe('100%');
  expect(parseAnsiLine('done\r').text).toBe('done');
  expect(parseAnsiLine(`${ESC}(B${ESC}[mplain${ESC}7${ESC}=${ESC}`).text).toBe('plain');
});

test('a chunk that stops mid-line is finished by the next one', () => {
  const first = appendToLog(emptyLog, `+ bun test\n${ESC}[32mpas`);
  expect(logText(logLines(first))).toBe('+ bun test\npas');
  const second = appendToLog(first, 'sed\nstill green\n');
  expect(logText(logLines(second))).toBe('+ bun test\npassed\nstill green');
  // The colour was never reset, so it carries on to the next line.
  expect(logLines(second)[2].spans[0].fg).toBe(2);
});

test('the script and teardown parts are found from the step commands', () => {
  const commands = { script_commands: [{ command: 'bun run build' }] };
  const log = appendToLog(emptyLog, '+ git clone\n+ bun run build\nbuilt\nSearching for test report files in directories named [x]\nbye\n', commands);
  expect(log.lines.map((l) => l.starts)).toEqual([undefined, 'script', undefined, 'teardown', undefined]);
});

test('search marks each match, even across colours', () => {
  const spans = [{ text: 'fail fa' }, { text: 'il', fg: 1 as const }];
  expect(markMatches(spans, 'fail').map((s) => [s.text, !!s.match])).toEqual([
    ['fail', true],
    [' ', false],
    ['fa', true],
    ['il', true],
  ]);
});

async function failedStep() {
  const { client, server } = mockClient();
  const base = '/repositories/northwind/storefront-web';
  const failed = (await client.getAll<Pipeline>(`${base}/pipelines`, { query: { status: 'FAILED' } }))[0];
  const [step] = await client.getAll<Step>(`${base}/pipelines/${encodeURIComponent(failed.uuid)}/steps`);
  const url = `${base}/pipelines/${encodeURIComponent(failed.uuid)}/steps/${encodeURIComponent(step.uuid)}/log`;
  return { client, server, step, url };
}

test('only what is new is asked for, and nothing new is not an error', async () => {
  const { client, step, url } = await failedStep();
  const send = jest.spyOn(client, 'send');
  const first = await fetchLog(client, url, noLog, step);
  expect(logText(logLines(first))).toContain('AssertionError');
  expect(first.offset).toBe(utf8Length(await client.getText(url)));

  send.mockClear();
  const again = await fetchLog(client, url, first, step);
  expect(send.mock.calls[0][4]).toMatchObject({ Range: `bytes=${first.offset}-` });
  // 416: there is nothing past the end.
  expect(again).toBe(first);
});

test('a later piece is appended to an earlier one', async () => {
  const { client, step, url } = await failedStep();
  const whole = await fetchLog(client, url, noLog, step);
  const text = await client.getText(url);
  const half = { ...appendToLog(emptyLog, text.slice(0, 100), step), offset: utf8Length(text.slice(0, 100)), exists: true };
  const rest = await fetchLog(client, url, { ...noLog, ...half }, step);
  expect(logText(logLines(rest))).toBe(logText(logLines(whole)));
  expect(rest.offset).toBe(whole.offset);
});

test('nothing is lost from a log that is not all valid text', async () => {
  // \xE9 is "é" in Latin-1, and on its own it isn't UTF-8.
  const whole = Buffer.from('caf\xE9\nsecond line\nthird line\n', 'latin1');
  let written = 12;
  const client = clientWith(async (_url, init) => {
    const from = Number(/bytes=(\d+)-/.exec((init.headers as Record<string, string>).Range ?? '')?.[1] ?? 0);
    const ranged = 'Range' in (init.headers as object);
    const range = `bytes ${from}-${written - 1}/${written}`;
    return {
      status: ranged ? 206 : 200,
      headers: { get: (name) => (ranged && name === 'Content-Range' ? range : null) },
      text: async () => whole.subarray(from, written).toString('utf8'),
    };
  });
  const first = await fetchLog(client, '/log', noLog, {});
  written = whole.length;
  expect(logText(logLines(await fetchLog(client, '/log', first, {})))).toBe('caf\uFFFD\nsecond line\nthird line');
});

test('a step without a log yet is not an error', async () => {
  const { client } = mockClient();
  const base = '/repositories/northwind/storefront-web';
  const paused = (await client.getAll<Pipeline>(`${base}/pipelines`, { query: { status: 'PAUSED' } }))[0];
  const steps = await client.getAll<Step>(`${base}/pipelines/${encodeURIComponent(paused.uuid)}/steps`);
  const manual = steps.find((s) => s.state.stage?.name === 'PAUSED')!;
  const url = `${base}/pipelines/${encodeURIComponent(paused.uuid)}/steps/${encodeURIComponent(manual.uuid)}/log`;
  await expect(fetchLog(client, url, noLog, manual)).resolves.toBe(noLog);
});

describe('a log that has moved to storage', () => {
  const signed = 'https://storage.example/log?signature=abc';
  const moved = () =>
    clientWith(async () => ({ status: 307, headers: { get: (name) => (name === 'Location' ? signed : null) }, text: async () => '' }));
  const stored = (status: number, body: string, headers: Record<string, string> = {}) =>
    jest.spyOn(globalThis, 'fetch').mockResolvedValue({ status, headers: new Headers(headers), text: async () => body } as Response);
  afterEach(() => jest.restoreAllMocks());

  test('is read without our credentials', async () => {
    const fetched = stored(200, 'done\n');
    const log = await fetchLog(moved(), '/log', noLog, {});
    expect(logText(logLines(log))).toBe('done');
    expect(fetched).toHaveBeenCalledWith(signed, expect.objectContaining({ credentials: 'omit', headers: { Range: 'bytes=0-' } }));
  });

  test('carries on from where the live log stopped', async () => {
    const fetched = stored(206, 'end\n', { 'Content-Range': 'bytes 6-9/10' });
    const before = { ...appendToLog(emptyLog, 'start\n'), offset: 6, exists: true };
    const log = await fetchLog(moved(), '/log', before, {});
    expect(logText(logLines(log))).toBe('start\nend');
    expect(fetched).toHaveBeenCalledWith(signed, expect.objectContaining({ credentials: 'omit', headers: { Range: 'bytes=6-' } }));
  });

  test('gives up when storage never answers', async () => {
    jest.useFakeTimers();
    jest.spyOn(globalThis, 'fetch').mockReturnValue(new Promise(() => {}));
    const read = expect(fetchLog(moved(), '/log', noLog, {})).rejects.toMatchObject({ kind: 'network' });
    await jest.advanceTimersByTimeAsync(61_000);
    await read;
    jest.useRealTimers();
  });

  test('has nothing more to give when it was already read to the end', async () => {
    stored(416, '<Error/>');
    const before = { ...appendToLog(emptyLog, 'all of it\n'), offset: 10, exists: true };
    await expect(fetchLog(moved(), '/log', before, {})).resolves.toBe(before);
  });
});
