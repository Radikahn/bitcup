import { grammarFor, languageForName, languageForPath, LineHighlighter, toSegments, displayText } from '../highlight';
import { languageNames } from '../highlight/languages';
import { INITIAL, tokenizeLine } from '../highlight/tokenizer';
import { syntax } from '../highlight/palette';
import { palettes } from '../../theme';

/** "kind:text" for every coloured token, across lines. */
function colours(language: string, source: string): string[] {
  const grammar = grammarFor(language)!;
  let state = INITIAL;
  return source.split('\n').flatMap((line) => {
    const result = tokenizeLine(grammar, line, state);
    state = result.state;
    return result.tokens.map((t) => `${t.kind}:${line.slice(t.start, t.end)}`);
  });
}

test('chooses a language from the path', () => {
  const cases: [string, string | undefined][] = [
    ['src/App.tsx', 'tsx'],
    ['Dockerfile', 'dockerfile'],
    ['docker/Dockerfile.dev', 'dockerfile'],
    ['.env.local', 'shell'],
    ['bitbucket-pipelines.yml', 'yaml'],
    ['Cargo.lock', 'toml'],
    ['a/b/MAIN.TF', 'hcl'],
    ['LICENSE', undefined],
    ['photo.raw', undefined],
  ];
  for (const [path, language] of cases) expect([path, languageForPath(path)]).toEqual([path, language]);
  expect(languageForName('c++ {.numberLines}')).toBe('c');
  expect(languageForName('sh')).toBe('shell');
  expect(languageForName('text')).toBeUndefined();
  expect(languageForName('constructor')).toBeUndefined();
});

test('every grammar compiles and gets through awkward input without stalling', () => {
  const awkward = ['', '"', "'", '`${', '/* <!-- """ \'\'\'', '<div class="', '#', '\\', '@@ -1 +1 @@', '}}}}', '日本語 🎉', '$', '```'];
  for (const language of languageNames()) {
    let state = INITIAL;
    for (const line of [...awkward, ...awkward]) {
      const result = tokenizeLine(grammarFor(language)!, line, state);
      state = result.state;
      let last = 0;
      for (const token of result.tokens) {
        expect(token.start).toBeGreaterThanOrEqual(last);
        expect(token.end).toBeGreaterThan(token.start);
        expect(token.end).toBeLessThanOrEqual(line.length);
        last = token.end;
      }
    }
  }
});

describe('grammars', () => {
  test('TypeScript', () => {
    expect(colours('typescript', "const a: Money = await load(`x ${b + '}'} y`, 1.5); // done")).toEqual([
      'keyword:const', 'type:Money', 'keyword:await', 'function:load', 'string:`x ', 'keyword:${', "string:'}'", 'string: y`', 'number:1.5', 'comment:// done',
    ]);
  });
  test('comparisons, generics and regular expressions are not elements', () => {
    expect(colours('tsx', 'if (a < b && c > d) useState<Foo>(x.replace(/<b"/g, 1 / 2 / 3))')).toEqual([
      'keyword:if', 'type:Foo', 'function:replace', 'string:/<b"/g', 'number:1', 'number:2', 'number:3',
    ]);
  });
  test('JSX', () => {
    expect(colours('tsx', '<Row title="a"\n  onPress={() => go({ a: 1 })}>\n  {name}\n</Row>;\nconst x = 1;')).toEqual([
      'tag:<Row', 'attribute:title', 'string:"a"', 'attribute:onPress', 'function:go', 'number:1', 'tag:>', 'tag:</Row>', 'keyword:const', 'number:1',
    ]);
  });
  test('block comments and strings carry over lines', () => {
    expect(colours('java', 'a(); /* one\nif two\nthree */ return;')).toEqual(['function:a', 'comment:/* one', 'comment:if two', 'comment:three */', 'keyword:return']);
    expect(colours('python', 'x = """a\nif b\n""" + None')).toEqual(['string:"""a', 'string:if b', 'string:"""', 'number:None']);
  });
  test('YAML', () => {
    expect(colours('yaml', '- step:\n    name: Build # now\n    image: "node:20"\n    url: http://a.b:80')).toEqual([
      'attribute:step', 'attribute:name', 'comment:# now', 'attribute:image', 'string:"node:20"', 'attribute:url',
    ]);
  });
  test('shell', () => {
    expect(colours('shell', 'if [ "$A" = 1 ]; then echo ${B#x} --flag; fi # note')).toEqual([
      'keyword:if', 'string:"', 'attribute:$A', 'string:"', 'number:1', 'keyword:then', 'function:echo', 'attribute:${B#x}', 'type:--flag', 'keyword:fi', 'comment:# note',
    ]);
  });
  test('HTML switches to script and back', () => {
    expect(colours('html', '<p class="a">if</p>\n<script>\nconst a = 1;\n</script>\n<b>const</b>')).toEqual([
      'tag:<p', 'attribute:class', 'string:"a"', 'tag:>', 'tag:</p>', 'tag:<script>', 'keyword:const', 'number:1', 'tag:</script>', 'tag:<b>', 'tag:</b>',
    ]);
  });
  test('CSS', () => {
    expect(colours('css', '.a:hover { color: #fff; margin: 4px }')).toEqual(['tag:.a', 'attribute:color', 'number:#fff', 'attribute:margin', 'number:4px']);
  });
  test('SQL ignores case', () => {
    expect(colours('sql', "select * FROM t WHERE a = 'it''s' -- x")).toEqual(['keyword:select', 'keyword:FROM', 'keyword:WHERE', "string:'it''s'", 'comment:-- x']);
  });
  test('JSON keys differ from values', () => {
    expect(colours('json', '{"a": "b", "c": [1, true]}')).toEqual(['attribute:"a"', 'string:"b"', 'attribute:"c"', 'number:1', 'number:true']);
  });
  test('Rust lifetimes are not strings', () => {
    expect(colours('rust', "fn f<'a>(x: &'a str) -> char { 'x' }")).toEqual([
      'keyword:fn', "attribute:'a", "attribute:'a", 'type:str', 'type:char', "string:'x'",
    ]);
  });
});

describe('LineHighlighter', () => {
  const grammar = grammarFor('java');
  test('keeps separate states for the two sides of a diff', () => {
    const h = new LineHighlighter(grammar, [
      { kind: 'remove', text: '/* old' },
      { kind: 'add', text: 'int a;' },
      { kind: 'remove', text: 'int b;' },
      { kind: 'context', text: 'x();' },
    ]);
    expect(h.stateAt(1)).toBe('root');
    expect(h.stateAt(2)).toBe('root/comment');
    expect(h.stateAt(3)).toBe('root');
  });

  test('guesses far lines, then corrects them in the background', () => {
    jest.useFakeTimers();
    try {
      const h = new LineHighlighter(grammar, ['/*', ...Array.from({ length: 5000 }, () => 'x')].map((text) => ({ text })));
      const notified = jest.fn();
      expect(h.stateAt(4000)).toBe('root');
      h.subscribe(4000, notified);
      jest.runAllTimers();
      expect(notified).toHaveBeenCalled();
      expect(h.stateAt(4000)).toBe('root/comment');
    } finally {
      jest.useRealTimers();
    }
  });
});

test('segments overlay changed ranges on tokens and keep the text intact', () => {
  const tokens = [{ start: 0, end: 5, kind: 'keyword' as const }, { start: 6, end: 9, kind: 'string' as const }];
  const segments = toSegments('const abc;', tokens, [[3, 7], [9, 10]]);
  expect(segments).toEqual([
    { text: 'con', kind: 'keyword' },
    { text: 'st', kind: 'keyword', strong: true },
    { text: ' ', kind: undefined, strong: true },
    { text: 'a', kind: 'string', strong: true },
    { text: 'bc', kind: 'string' },
    { text: ';', kind: undefined, strong: true },
  ]);
});

test('display text expands tabs and exposes characters that reorder code', () => {
  expect(displayText('\ta\tb')).toBe('    a   b');
  expect(displayText('if (admin\u202e)')).toBe('if (admin\\u202e)');
});

test('syntax colours are readable on every background they appear on', () => {
  const luminance = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contrast = (a: string, b: string) => {
    const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  const failures: string[] = [];
  for (const scheme of ['light', 'dark'] as const) {
    for (const background of ['surface', 'surfaceRaised', 'accentSoft', 'diffAdd', 'diffRemove', 'diffAddStrong', 'diffRemoveStrong'] as const) {
      for (const [kind, colour] of Object.entries(syntax[scheme])) {
        const ratio = contrast(colour, palettes[scheme][background]);
        if (ratio < 4.5) failures.push(`${scheme} ${kind} on ${background}: ${ratio.toFixed(2)}`);
      }
    }
  }
  expect(failures).toEqual([]);
});
