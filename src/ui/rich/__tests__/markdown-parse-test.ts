import { links } from '@/lib/links';
import { parseMarkdown, setTask, type Block, type Inline, type MarkdownContext } from '../markdown/parse';
import { imagePath, resolveImage, resolveLink } from '../markdown/targets';

const repo = { workspace: 'northwind', repo: 'web', ref: 'main' };

/** A compact notation: styles in brackets before the text, link targets after an arrow. */
function show(run: Inline): string {
  if (run.type === 'break') return '<br>';
  if (run.type === 'image') return `img(${run.alt}:${!run.image ? 'blocked' : run.image.kind === 'repo' ? imagePath(run.image) : run.image.url})`;
  const styles = (['bold', 'italic', 'strike', 'underline', 'code', 'mention'] as const).filter((k) => run[k]).join('+');
  const link = run.link && ` -> ${run.link.kind === 'app' ? run.link.href : run.link.url}`;
  return `${styles && `[${styles}]`}${run.text}${link ?? ''}`;
}
const inline = (source: string, context: MarkdownContext = { repo }) => {
  const [block, ...rest] = parseMarkdown(source, context);
  expect(rest).toEqual([]);
  return (block as Extract<Block, { type: 'paragraph' }>).content.map(show);
};
const types = (blocks: Block[]) => blocks.map((b) => b.type);
const everything = (value: unknown) => JSON.stringify(value);

test('inline styles nest', () => {
  expect(inline('a **b _c_ `d`** ~~e~~')).toEqual(['a ', '[bold]b ', '[bold+italic]c', '[bold] ', '[bold+code]d', ' ', '[strike]e']);
  expect(inline('one\ntwo  \nthree')).toEqual(['one two', '<br>', 'three']);
  expect(inline('a &amp; b &lt;c&gt; &#169; \\*d\\*')).toEqual(['a & b <c> © ', '*', 'd', '*']);
});

test('blocks', () => {
  const blocks = parseMarkdown('# H\n\ntext\n\n> q\n\n---\n\n```ts\ncode\n```\n\n```suggestion\nfix\n```\n\n| a | b |\n|:-:|--:|\n| 1 | 2 |\n\n3. x\n4. y');
  expect(types(blocks)).toEqual(['heading', 'paragraph', 'quote', 'rule', 'code', 'code', 'table', 'list']);
  expect(blocks[4]).toEqual({ type: 'code', text: 'code', language: 'ts', suggestion: false });
  expect(blocks[5]).toMatchObject({ text: 'fix', suggestion: true });
  expect(blocks[6]).toMatchObject({ align: ['center', 'right'] });
  expect(blocks[7]).toMatchObject({ items: [{ marker: '3.' }, { marker: '4.' }] });
});

test('task items are numbered in reading order, and toggling edits the matching one', () => {
  const source = '- [ ] a\n  - [x] b\n- plain\n\n```\n- [ ] not a task\n```\n\n> 1. [ ] c';
  const found: [number, boolean][] = [];
  const visit = (blocks: Block[]) =>
    blocks.forEach((b) => {
      if (b.type === 'quote') visit(b.blocks);
      if (b.type === 'list') b.items.forEach((item) => (item.task && found.push([item.task.index, item.task.checked]), visit(item.blocks)));
    });
  visit(parseMarkdown(source));
  expect(found).toEqual([[0, false], [1, true], [2, false]]);
  expect(setTask(source, 2, true)).toBe(source.replace('1. [ ] c', '1. [x] c'));
  expect(setTask(source, 1, false)).toBe(source.replace('[x] b', '[ ] b'));
});

describe('Bitbucket additions', () => {
  test('mentions use names from the rendered HTML or known people, never IDs', () => {
    const html = '<p>Hi <span class="ap-mention ap-mention-me" data-atlassian-id="712020:42ae-b1">@Mei &amp; Co</span></p>';
    const people = [{ type: 'user', uuid: '{b62c-43e8}', display_name: 'Sam', account_id: '557058:aa' }];
    expect(inline('Hi @{712020:42ae-b1}, @{557058:aa}, @{{b62c-43e8}} and @{712020:0000}', { html, people })).toEqual([
      'Hi ', '[mention]@Mei & Co', ', ', '[mention]@Sam', ', ', '[mention]@Sam', ' and ', '[mention]@someone',
    ]);
  });
  test('emoji shortcodes', () => {
    const html = '<img class="emoji" src="x" alt="🦊" title=":fox:" />';
    expect(inline('a :tada: :fox: :nope: 10:30:00', { html })).toEqual(['a ', '🎉', ' ', '🦊', ' :nope: 10:30:00']);
  });
  test('pull request numbers and commit hashes', () => {
    const hash = 'a50139bf251bd2a8986d45eecbaa917621672fd6';
    expect(inline(`Fixes #12, see ${hash} and a50139b.`)).toEqual([
      'Fixes ', `#12 -> ${links.pullRequest(repo, 12)}`, ', see ', `a50139bf251b -> ${links.commit(repo, hash)}`, ' and ', `a50139b -> ${links.commit(repo, 'a50139b')}`, '.',
    ]);
    // Words, numbers, colours, code and links are left alone.
    expect(inline('defaced 1234567 a#1 &#35;x `a50139b #1`')).toEqual(['defaced 1234567 a#1 #x ', '[code]a50139b #1']);
    expect(inline('#1 a50139b', {})).toEqual(['#1 a50139b']);
  });
  test("drops the editor's leftovers", () => {
    expect(inline("[a](https://x.io){: data-inline-card='' } b")).toEqual(['a -> https://x.io', ' b']);
    expect(types(parseMarkdown('a\n\n\u200c\n\nb'))).toEqual(['paragraph', 'paragraph']);
  });
});

describe('links', () => {
  test('relative links open files in the app and stay inside the repository', () => {
    const cases: [string, unknown][] = [
      ['docs/a%20b.md', links.file(repo, 'docs/a b.md', 'main')],
      ['./src/x.ts#lines-12:20', links.file(repo, 'src/x.ts', 'main', 12)],
      ['src/', links.source(repo, 'main', 'src')],
      ['/LICENSE', links.file(repo, 'LICENSE', 'main')],
      ['../../../../etc/passwd', links.file(repo, 'etc/passwd', 'main')],
    ];
    for (const [url, href] of cases) expect([url, resolveLink(url, repo)]).toEqual([url, { kind: 'app', href }]);
    expect(resolveLink('../b.md', { ...repo, path: 'docs/guide/a.md' })).toEqual({ kind: 'app', href: links.file(repo, 'docs/b.md', 'main') });
    expect(resolveLink('a.md')).toBeUndefined();
    expect(resolveLink('#section', repo)).toBeUndefined();
  });
  test('bitbucket.org pages open in the app when it has them', () => {
    const other = { workspace: 'acme', repo: 'api' };
    const site = 'https://bitbucket.org/acme/api';
    expect(resolveLink(`${site}/pull-requests/7/overview`)).toEqual({ kind: 'app', href: links.pullRequest(other, 7) });
    expect(resolveLink(`${site}/commits/a50139b`)).toEqual({ kind: 'app', href: links.commit(other, 'a50139b') });
    expect(resolveLink(`${site}/src/main/a/b.go#lines-3`)).toEqual({ kind: 'app', href: links.file(other, 'a/b.go', 'main', 3) });
    for (const url of [`${site}/issues/4`, `${site}/pull-requests/7/_/diff#comment-9`, 'https://bitbucket.org/product', 'https://bitbucket.org.evil.io/acme/api']) {
      expect(resolveLink(url)).toEqual({ kind: 'web', url });
    }
  });
});

describe('untrusted input', () => {
  const hostile = [
    'javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'java\nscript:alert(1)', ' \u0001javascript:alert(1)', 'data:text/html,<script>',
    'vbscript:x', 'file:///etc/passwd', 'bitcup://account/keys', 'intent://x#Intent;end', 'tel:+15551234', 'blob:https://x', '\\\\evil\\share', 'x-apple.systempreferences:',
  ];
  test('only web and mail links survive', () => {
    for (const url of hostile) {
      expect([url, resolveLink(url, repo)]).toEqual([url, undefined]);
      expect([url, resolveImage(url, repo)]).toEqual([url, undefined]);
    }
    for (const url of [...hostile, 'java&#10;script:alert(1)', '&#106;avascript:alert(1)', 'bitcup&colon;//x']) {
      for (const source of [`[x](<${url}>)`, `<a href="${url}">x</a>`, `![x](<${url}>)`, `<img src='${url}'>`, `[x][r]\n\n[r]: <${url}>`]) {
        const output = everything(parseMarkdown(source, { repo }));
        expect(output).not.toMatch(/"kind":"web"/);
        expect(output).not.toMatch(/bitcup:|"url"/);
      }
    }
  });
  test('raw HTML never survives, but its text and simple styles do', () => {
    expect(inline('<b>x</b> <i>y</i> H<sub>2</sub>O <kbd>K</kbd><!-- z --> <span onclick="x()">w</span>')).toEqual(['[bold]x', ' ', '[italic]y', ' H2O ', '[code]K', ' w']);
    expect(everything(parseMarkdown('<script>alert(1)</script>\n\n<style>a{}</style>\n\n<iframe src="https://x"></iframe>'))).toBe('[]');
    expect(inline('Returns a List<String> here')).toEqual(['Returns a List<String> here']);
  });
  test('HTML blocks in READMEs keep their logo and heading', () => {
    const blocks = parseMarkdown('<p align="center">\n  <a href="https://x.io"><img src="logo.png" alt="Logo"></a>\n</p>\n<h1 align="center">Name</h1>', { repo });
    expect(blocks.map((b) => ('content' in b ? b.content.map(show) : b))).toEqual([['img(Logo:/repositories/northwind/web/src/main/logo.png)'], ['Name']]);
  });
  test('repository images go through the API; nothing can climb out of it', () => {
    const at = (url: string) => {
      const image = resolveImage(url, repo);
      return image?.kind === 'repo' ? imagePath(image) : image?.url;
    };
    expect(at('a b/c.png?raw=1')).toBe('/repositories/northwind/web/src/main/a%20b/c.png');
    expect(at('../../../../user')).toBe('/repositories/northwind/web/src/main/user');
    expect(at('..%2f..%2f..%2fuser')).toBe('/repositories/northwind/web/src/main/user');
    expect(at('https://bitbucket.org/acme/api/raw/abc/x.png')).toBe('/repositories/acme/api/src/abc/x.png');
    expect(at('//cdn.io/x.png')).toBe('https://cdn.io/x.png');
    expect(at('http://insecure.io/x.png')).toBeUndefined();
    expect(resolveImage('x.png', { workspace: 'a', repo: 'b' })).toMatchObject({ ref: 'HEAD' });
  });
  test('strikes and wide tables still work', () => {
    expect(inline('~~gone~~  \nand ~this~')).toEqual(['[strike]gone', '<br>', 'and ', '[strike]this']);
    const wide = `${'|a'.repeat(60)}|\n${'|-'.repeat(60)}|\n|x|y|\n`;
    expect(parseMarkdown(wide)).toMatchObject([{ type: 'table', header: { length: 60 }, rows: [{ length: 60 }] }]);
  });
  test('a long document keeps its formatting to the end', () => {
    const blocks = parseMarkdown(`${'Some *text* with a [link](https://x.io), `code` and **bold** too.\n\n'.repeat(4_000)}*end*`);
    expect(blocks).toHaveLength(4_001);
    expect(blocks.at(-1)).toMatchObject({ content: [{ text: 'end', italic: true }] });
  });
  test('pathological input finishes quickly', () => {
    const inputs = ['>'.repeat(20_000) + 'x', '['.repeat(20_000), '*a '.repeat(10_000), '<b>'.repeat(5_000), '- '.repeat(3_000) + 'x', '`'.repeat(20_000), '|'.repeat(5_000) + '\n' + '|-'.repeat(5_000), '&'.repeat(50_000), '@{'.repeat(20_000)];
    inputs.push('~a~~b '.repeat(20_000), `a${' '.repeat(100_000)}b`, '{: data-'.repeat(35_000), `${'|a'.repeat(3_000)}\n${'|-'.repeat(3_000)}\n${'|\n'.repeat(10_000)}`);
    // These took half a minute or never finished on a phone, whose engine copies text that Node shares.
    inputs.push('**a '.repeat(16_000) + ' a**'.repeat(16_000), '>'.repeat(300_000), '~a~~b '.repeat(50_000));
    for (const input of inputs) {
      const start = Date.now();
      expect(() => parseMarkdown(input, { repo })).not.toThrow();
      expect([input.slice(0, 8), Date.now() - start < 1_500]).toEqual([input.slice(0, 8), true]);
    }
  });
});
