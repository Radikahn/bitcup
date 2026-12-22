import { compile, type CompiledGrammar, type Grammar, type Mode, type Rule } from './tokenizer';

const WORD: Rule = ['[A-Za-z_$][\\w$]*', 'word'];
const NUMBER: Rule = ['\\b(?:0[xX][\\da-fA-F_]+|0[bB][01_]+|0[oO][0-7_]+|\\d[\\d_]*(?:\\.\\d[\\d_]*)?(?:[eE][+-]?\\d+)?)[a-zA-Z%]*', 'number'];
const DOUBLE: Rule = ['"(?:[^"\\\\]|\\\\.)*"', 'string'];
const SINGLE: Rule = ["'(?:[^'\\\\]|\\\\.)*'", 'string'];
const SLASHES: Rule = ['\\/\\/.*', 'comment'];
const HASH: Rule = ['#.*', 'comment'];
/** Shell-like comments: `#` only counts at the start of a word. */
const HASH_WORD: Rule = ['(?<![^\\s;])#.*', 'comment'];
const BLOCK: Rule = ['\\/\\*', 'comment', '>comment'];
const ANNOTATION: Rule = ['@[A-Za-z_][\\w.]*', 'attribute'];

const until = (end: string, rest: Mode['rest'], extra: Rule[] = []): Mode => ({ rules: [...extra, [end, rest ?? null, '<']], rest });
const COMMENT = until('\\*\\/', 'comment');
const ESCAPE: Rule = ['\\\\.', 'string'];

/** Languages with C's comments and strings, which is most of them. */
const cLike = (words: Grammar['words'], { rules = [], modes = {} }: { rules?: Rule[]; modes?: Record<string, Mode> } = {}): Grammar => ({
  guess: true,
  words,
  modes: { root: { rules: [SLASHES, BLOCK, ...rules, DOUBLE, SINGLE, NUMBER, WORD] }, comment: COMMENT, ...modes },
});

const JS_WORDS = {
  keyword:
    'as async await break case catch class const continue debugger default delete do else export extends finally for from function get if import in instanceof let new of return set static super switch this throw try typeof var void while with yield',
  number: 'true false null undefined NaN Infinity',
};
const TS_WORDS = {
  keyword: `${JS_WORDS.keyword} abstract declare enum implements infer interface is keyof module namespace override private protected public readonly satisfies type`,
  number: JS_WORDS.number,
  type: 'any bigint boolean never number object string symbol unknown',
};

function javascript(words: Grammar['words'], jsx: boolean): Grammar {
  // `<` opens an element unless it follows a name, where it is a comparison or a type argument.
  const element: Rule = ['(?<![\\w$)\\].])<(?:\\/?[A-Za-z][\\w.:-]*|\\/?(?=>))', 'tag', '>element'];
  const rules: Rule[] = [
    SLASHES,
    BLOCK,
    ['`', 'string', '>template'],
    ['\\/(?<=(?:^|[(,=:[!&|?{;>]|\\breturn)\\s*\\/)(?![*/])(?:[^/\\\\[]|\\\\.|\\[(?:[^\\]\\\\]|\\\\.)*\\])+\\/[a-z]*', 'string'],
    ...(jsx ? [element] : []),
    DOUBLE,
    SINGLE,
    ANNOTATION,
    NUMBER,
    WORD,
  ];
  return {
    guess: true,
    words,
    modes: {
      root: { rules },
      comment: COMMENT,
      template: until('`', 'string', [ESCAPE, ['\\$\\{', 'keyword', '>braces']]),
      // Braces nest so that a template or attribute knows where its expression ends.
      braces: { rules: [['\\{', null, '>braces'], ['\\}', null, '<'], ...rules] },
      element: {
        rules: [['\\/?>', 'tag', '<'], ['\\{', null, '>braces'], BLOCK, DOUBLE, SINGLE, ['[A-Za-z_][\\w:.-]*', 'attribute']],
      },
    },
  };
}

function markup(embedded: boolean): Grammar {
  const base: Rule[] = [
    ['<!--', 'comment', '>remark'],
    ['<!\\[CDATA\\[', 'string', '>cdata'],
    ['<[!?][^>]*>?', 'keyword'],
    ['&(?:#\\w+|\\w+);', 'number'],
  ];
  const attributes: Rule[] = [['"', 'string', '>double'], ["'", 'string', '>single'], ['[^\\s=>"\'/]+', 'attribute']];
  const script = javascript(TS_WORDS, false);
  return {
    guess: true,
    words: TS_WORDS,
    modes: {
      root: {
        rules: [
          ...base,
          ...(embedded
            ? ([
                ['<script(?=[\\s>])', 'tag', '>scriptTag'],
                ['<style(?=[\\s>])', 'tag', '>styleTag'],
              ] as Rule[])
            : []),
          ['<\\/?[A-Za-z_][\\w:.-]*', 'tag', '>tag'],
        ],
      },
      tag: { rules: [['\\/?>', 'tag', '<'], ...attributes] },
      remark: until('-->', 'comment'),
      cdata: until('\\]\\]>', 'string'),
      double: until('"', 'string'),
      single: until("'", 'string'),
      ...(embedded
        ? {
            scriptTag: { rules: [['\\/>', 'tag', '<'], ['>', 'tag', '=script'], ...attributes] satisfies Rule[] },
            styleTag: { rules: [['\\/>', 'tag', '<'], ['>', 'tag', '=style'], ...attributes] satisfies Rule[] },
            script: { rules: [['(?=<\\/script)', null, '<'], ...script.modes.root.rules] satisfies Rule[] },
            template: script.modes.template,
            braces: script.modes.braces,
            comment: COMMENT,
            style: { rules: [['(?=<\\/style)', null, '<'], ...CSS_RULES] satisfies Rule[] },
          }
        : {}),
    },
  };
}

const CSS_RULES: Rule[] = [
  BLOCK,
  DOUBLE,
  SINGLE,
  ['@[\\w-]+', 'keyword'],
  ['#[\\da-fA-F]{3,8}\\b', 'number'],
  ['-?\\d*\\.?\\d+(?:[a-z]+|%)?', 'number'],
  ['--[\\w-]+|\\$[\\w-]+', 'type'],
  ['[\\w-]+(?=\\()', 'function'],
  // A property when followed by a colon and a value; `a:hover` has no space or a brace later.
  ['[a-z-]+(?=\\s*:(?:\\s|[^{]*;))', 'attribute'],
  ['[.#&][A-Za-z_][\\w-]*', 'tag'],
  ['!important\\b', 'keyword'],
];

const SQL_WORDS = {
  keyword:
    'add all alter analyze and any as asc begin between by cascade case cast check column commit constraint create cross database default delete desc distinct drop else end exists explain false fetch for foreign from full function grant group having if ilike in index inner insert intersect into is join key language left like limit materialized not null offset on or order outer over partition primary procedure references replace returning returns revoke right rollback row rows schema select set table temporary then to transaction trigger true truncate union unique update using values view when where window with',
  type: 'bigint bigserial binary blob boolean bytea char date datetime decimal double float int integer interval json jsonb numeric real serial smallint text time timestamp timestamptz tinyint uuid varbinary varchar',
};

/** Tag-free config formats: `key = value` with comments. */
const keyValue = (rules: Rule[] = []): Grammar => ({
  words: { number: 'true false null yes no on off nan inf' },
  modes: {
    root: { rules: [...rules, ['^\\s*[#;!].*', 'comment'], ['^\\s*\\[.*\\]', 'type'], ['^\\s*[^\\s=:"\'][^=:]*(?=\\s*[=:])', 'attribute'], DOUBLE, SINGLE, NUMBER, WORD, HASH_WORD] },
  },
});

const grammars: Record<string, () => Grammar> = {
  javascript: () => javascript(JS_WORDS, true),
  typescript: () => javascript(TS_WORDS, false),
  tsx: () => javascript(TS_WORDS, true),
  json: () => ({
    words: { number: 'true false null' },
    modes: { root: { rules: [SLASHES, BLOCK, ['"(?:[^"\\\\]|\\\\.)*"(?=\\s*:)', 'attribute'], DOUBLE, NUMBER, WORD] }, comment: COMMENT },
  }),
  java: () =>
    cLike(
      {
        keyword:
          'abstract assert break case catch class const continue default do else enum extends final finally for if implements import instanceof interface native new non-sealed package permits private protected public record return sealed static strictfp super switch synchronized this throw throws transient try var volatile when while yield',
        type: 'boolean byte char double float int long short void',
        number: 'true false null',
      },
      { rules: [['"""', 'string', '>text'], ANNOTATION], modes: { text: until('"""', 'string', [ESCAPE]) } },
    ),
  kotlin: () =>
    cLike(
      {
        keyword:
          'abstract actual annotation as break by catch class companion const constructor continue crossinline data do else enum expect external final finally for fun get if import in infix init inline inner interface internal is lateinit noinline object open operator out override package private protected public reified return sealed set super suspend tailrec this throw try typealias val value var vararg when where while',
        number: 'true false null',
      },
      { rules: [['"""', 'string', '>text'], ANNOTATION], modes: { text: until('"""', 'string') } },
    ),
  swift: () =>
    cLike(
      {
        keyword:
          'actor any as associatedtype async await break case catch class continue convenience default defer deinit didSet do else enum extension fallthrough fileprivate final for func get guard if import in indirect infix init inout internal is isolated lazy let mutating nonisolated nonmutating open operator optional override postfix precedencegroup prefix private protocol public repeat required rethrows return self set some static struct subscript super switch throw throws try typealias unowned var weak where while willSet',
        type: 'Self Any Bool Int Double String',
        number: 'true false nil',
      },
      { rules: [['"""', 'string', '>text'], ANNOTATION, ['#[a-zA-Z]+', 'keyword']], modes: { text: until('"""', 'string', [ESCAPE]) } },
    ),
  objectivec: () =>
    cLike(
      {
        keyword:
          'assign atomic auto break case const continue copy default do else enum extern for goto if in inline nonatomic nonnull nullable readonly readwrite register retain return self sizeof static strong struct super switch typedef union volatile weak while __block __weak',
        type: 'BOOL Class IMP SEL bool char double float id instancetype int long short signed unsigned void',
        number: 'YES NO nil NULL true false',
      },
      { rules: [['^\\s*#\\s*\\w+', 'keyword'], ['@"(?:[^"\\\\]|\\\\.)*"', 'string'], ['@[a-z]\\w*', 'keyword']] },
    ),
  c: () =>
    cLike(
      {
        keyword:
          'alignas alignof and asm auto break case catch class co_await co_return co_yield concept const consteval constexpr constinit const_cast continue decltype default delete do dynamic_cast else enum explicit export extern final for friend goto if import inline module mutable namespace new noexcept not operator or override private protected public register reinterpret_cast requires restrict return sizeof static static_assert static_cast struct switch template this thread_local throw try typedef typeid typename union using virtual volatile while',
        type: 'bool char char8_t char16_t char32_t double float int int8_t int16_t int32_t int64_t long short signed size_t ssize_t uint8_t uint16_t uint32_t uint64_t unsigned void wchar_t string vector',
        number: 'true false nullptr NULL',
      },
      { rules: [['^\\s*#\\s*(?:include\\s*(?:<[^>]*>)?|\\w+)', 'keyword'], ['R"\\(', 'string', '>raw']], modes: { raw: until('\\)"', 'string') } },
    ),
  csharp: () =>
    cLike(
      {
        keyword:
          'abstract add and as async await base break case catch checked class const continue default delegate do else enum event explicit extern file finally fixed for foreach from get global goto group if implicit in init interface internal into is join let lock nameof namespace new not on operator or orderby out override params partial private protected public readonly record ref remove required return scoped sealed select set sizeof stackalloc static struct switch this throw try typeof unchecked unsafe using value var virtual volatile when where while with yield',
        type: 'bool byte char decimal double dynamic float int long nint nuint object sbyte short string uint ulong ushort void',
        number: 'true false null',
      },
      {
        rules: [['\\$*"""', 'string', '>raw'], ['(?:@\\$?|\\$@)"', 'string', '>verbatim'], ['^\\s*#\\w+.*', 'keyword'], ['^\\s*\\[[A-Za-z][^\\]]*\\]', 'attribute']],
        modes: { raw: until('"""', 'string'), verbatim: until('"(?!")', 'string', [['""', 'string']]) },
      },
    ),
  go: () =>
    cLike(
      {
        keyword: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var',
        type: 'any bool byte comparable complex64 complex128 error float32 float64 int int8 int16 int32 int64 rune string uint uint8 uint16 uint32 uint64 uintptr',
        number: 'true false nil iota',
      },
      { rules: [['`', 'string', '>raw']], modes: { raw: until('`', 'string') } },
    ),
  rust: () =>
    cLike(
      {
        keyword:
          'as async await break const continue crate dyn else enum extern fn for if impl in let loop macro_rules match mod move mut pub ref return self static struct super trait type union unsafe use where while',
        type: 'Self bool char f32 f64 i8 i16 i32 i64 i128 isize str u8 u16 u32 u64 u128 usize',
        number: 'true false',
      },
      {
        // Lifetimes look like the start of a character literal.
        rules: [["'[a-z_]\\w*(?!')", 'attribute'], ['#!?\\[[^\\]]*\\]?', 'attribute'], ['r#"', 'string', '>raw'], ['\\w+!(?=[\\s([{])', 'function'], ['b?"', 'string', '>text']],
        modes: { raw: until('"#', 'string'), text: until('"', 'string', [ESCAPE]) },
      },
    ),
  scala: () =>
    cLike(
      {
        keyword:
          'abstract case catch class def derives do else end enum export extends extension final finally for forSome given if implicit import inline lazy match new object opaque open override package private protected return sealed super then this throw trait transparent try type using val var while with yield',
        number: 'true false null',
      },
      { rules: [['[a-z]*"""', 'string', '>text'], ANNOTATION], modes: { text: until('"""', 'string') } },
    ),
  groovy: () =>
    cLike(
      {
        keyword:
          'abstract as assert break case catch class const continue def default do else enum extends final finally for goto if implements import in instanceof interface native new package private protected public return static super switch synchronized this throw throws trait transient try var volatile while',
        type: 'boolean byte char double float int long short void',
        number: 'true false null',
      },
      { rules: [['"""', 'string', '>text'], ["'''", 'string', '>plain'], ANNOTATION], modes: { text: until('"""', 'string', [ESCAPE]), plain: until("'''", 'string', [ESCAPE]) } },
    ),
  dart: () =>
    cLike(
      {
        keyword:
          'abstract as assert async await base break case catch class const continue covariant default deferred do else enum export extends extension external factory final finally for get hide if implements import in interface is late library mixin new on operator part required rethrow return sealed set show static super switch sync this throw try typedef var when while with yield',
        type: 'bool double dynamic int num void',
        number: 'true false null',
      },
      { rules: [['"""', 'string', '>text'], ["'''", 'string', '>plain'], ANNOTATION], modes: { text: until('"""', 'string'), plain: until("'''", 'string') } },
    ),
  php: () =>
    cLike(
      {
        keyword:
          'abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile enum extends final finally fn for foreach function global goto if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return static switch throw trait try unset use while xor yield',
        type: 'bool float int iterable mixed never object string void self parent',
        number: 'true false null',
      },
      { rules: [['<\\?(?:php|=)?|\\?>', 'keyword'], ['#(?!\\[).*', 'comment'], ['#\\[', 'attribute'], ['\\$[A-Za-z_]\\w*', 'attribute'], ['(?<![\\w$)])<\\/?[a-z][\\w-]*', 'tag']] },
    ),
  protobuf: () =>
    cLike({
      keyword: 'enum extend extensions import message oneof option optional package public repeated required reserved returns rpc service stream syntax to weak',
      type: 'bool bytes double fixed32 fixed64 float int32 int64 map sfixed32 sfixed64 sint32 sint64 string uint32 uint64',
      number: 'true false',
    }),
  python: () => ({
    guess: true,
    words: {
      keyword:
        'and as assert async await break case class continue def del elif else except finally for from global if import in is lambda match nonlocal not or pass raise return try type while with yield',
      type: 'bool bytes dict float frozenset int list object set str tuple self cls',
      number: 'True False None',
    },
    modes: {
      root: { rules: [HASH, ['[a-zA-Z]{0,2}"""', 'string', '>double'], ["[a-zA-Z]{0,2}'''", 'string', '>single'], ['^\\s*@[\\w.]+', 'attribute'], DOUBLE, SINGLE, NUMBER, WORD] },
      double: until('"""', 'string', [ESCAPE]),
      single: until("'''", 'string', [ESCAPE]),
    },
  }),
  ruby: () => ({
    guess: true,
    words: {
      keyword:
        'alias and attr_accessor attr_reader attr_writer begin break case class def defined? do else elsif end ensure extend for if in include module next not or prepend private protected public raise redo require require_relative rescue retry return self super then undef unless until when while yield',
      number: 'true false nil',
    },
    modes: {
      root: { rules: [['^=begin\\b.*', 'comment', '>doc'], HASH, DOUBLE, SINGLE, ['(?<!:):[a-zA-Z_]\\w*[?!]?|[a-zA-Z_]\\w*:(?!:)', 'attribute'], ['@{1,2}\\w+|\\$\\w+', 'attribute'], NUMBER, ['[A-Za-z_]\\w*[?!]?', 'word']] },
      doc: until('^=end\\b', 'comment'),
    },
  }),
  elixir: () => ({
    guess: true,
    words: {
      keyword: 'after alias and case catch cond def defdelegate defexception defimpl defmacro defmodule defp defprotocol defstruct do else end fn for if import in not or quote raise receive require rescue try unless unquote use when with',
      number: 'true false nil',
    },
    modes: {
      root: { rules: [HASH, ['"""', 'string', '>text'], DOUBLE, SINGLE, ['@\\w+', 'attribute'], ['(?<!:):[a-zA-Z_]\\w*[?!]?|[a-zA-Z_]\\w*:(?!:)', 'attribute'], NUMBER, ['[A-Za-z_]\\w*[?!]?', 'word']] },
      text: until('"""', 'string'),
    },
  }),
  shell: () => ({
    words: {
      keyword: 'alias break case continue declare do done elif else esac eval exec exit export fi for function if in local readonly return select set shift source then trap unset until while',
      function: 'awk cat cd chmod cp curl docker echo find git grep kubectl ln ls mkdir mv printf read rm sed sudo tar test touch xargs',
      number: 'true false',
    },
    modes: {
      root: { rules: [HASH_WORD, ['\\\\.', null], ['"', 'string', '>double'], ["'", 'string', '>single'], ['\\$(?:\\w+|\\{[^}]*\\}|[@#?$!*-])', 'attribute'], ['(?<=\\s)--?[A-Za-z][\\w-]*', 'type'], ['^\\s*\\w+(?=\\+?=)', 'attribute'], ['\\b\\d+\\b', 'number'], ['[A-Za-z_][\\w-]*', 'word']] },
      double: until('"', 'string', [ESCAPE, ['\\$(?:\\w+|\\{[^}]*\\})', 'attribute']]),
      single: until("'", 'string'),
    },
  }),
  powershell: () => ({
    guess: true,
    ignoreCase: true,
    words: {
      keyword: 'begin break catch class continue data do dynamicparam else elseif end enum exit filter finally for foreach from function if in param process return switch throw trap try until using while',
    },
    modes: {
      root: { rules: [['<#', 'comment', '>remark'], HASH_WORD, ['"(?:[^"`]|`.)*"', 'string'], ["'[^']*'", 'string'], ['\\$(?:true|false|null)\\b', 'number'], ['\\$[\\w:]+', 'attribute'], ['(?<=\\s)-[a-z]+', 'type'], ['[a-z]+-[a-z]+', 'function'], NUMBER, WORD] },
      remark: until('#>', 'comment'),
    },
  }),
  sql: () => ({
    guess: true,
    ignoreCase: true,
    words: SQL_WORDS,
    modes: { root: { rules: [['--.*', 'comment'], BLOCK, ["'(?:[^']|'')*'", 'string'], ['"[^"]*"|`[^`]*`', 'attribute'], NUMBER, WORD] }, comment: COMMENT },
  }),
  xml: () => markup(false),
  html: () => markup(true),
  css: () => ({ modes: { root: { rules: CSS_RULES }, comment: COMMENT } }),
  scss: () => ({ modes: { root: { rules: [SLASHES, ...CSS_RULES] }, comment: COMMENT } }),
  yaml: () => ({
    words: { number: 'true false null yes no on off True False' },
    modes: {
      root: { rules: [HASH_WORD, ['^(?:---|\\.\\.\\.)', 'keyword'], ['(?:"[^"]*"|\'[^\']*\'|[^\\s"\'#{\\[,&*!|>%@`-][^:#{},\\[\\]]*|-[^\\s:]+)(?=\\s*:(?:\\s|$))', 'attribute'], DOUBLE, ["'(?:[^']|'')*'", 'string'], ['[&*][\\w-]+|!!?[\\w/]*', 'type'], ['\\$\\{?\\w+\\}?', 'type'], ['(?<![\\w.:/-])-?\\d+(?:\\.\\d+)?(?![\\w.:-])', 'number'], ['[A-Za-z_][\\w./-]*', 'word']] },
    },
  }),
  toml: () => {
    const toml = keyValue([['"""', 'string', '>double'], ["'''", 'string', '>single']]);
    toml.modes.double = until('"""', 'string', [ESCAPE]);
    toml.modes.single = until("'''", 'string');
    return toml;
  },
  ini: () => keyValue(),
  dockerfile: () => ({
    modes: { root: { rules: [['^\\s*#.*', 'comment'], ['^\\s*[A-Za-z]+(?=\\s)', 'keyword'], ['\\b(?:AS|as)(?=\\s)', 'keyword'], DOUBLE, SINGLE, ['\\$(?:\\w+|\\{[^}]*\\})', 'attribute'], ['(?<=\\s)--[a-z][\\w-]*', 'type'], ['\\b\\d+(?:\\.\\d+)*\\b', 'number']] } },
  }),
  makefile: () => ({
    words: { keyword: 'define else endef endif export ifdef ifeq ifndef ifneq include override' },
    modes: { root: { rules: [HASH, ['^[^\\s:=#][^:=#]*(?=:(?!=))', 'function'], ['^\\s*[\\w.-]+(?=\\s*[:?+]?=)', 'attribute'], ['\\$(?:\\([^)]*\\)|\\{[^}]*\\}|[@<^*%?+])', 'type'], DOUBLE, SINGLE, WORD] } },
  }),
  hcl: () => ({
    guess: true,
    words: { keyword: 'data dynamic for for_each if import in lifecycle locals module moved output provider removed resource terraform variable', type: 'any bool list map number object set string tuple', number: 'true false null' },
    modes: { root: { rules: [HASH, SLASHES, BLOCK, ['^\\s*[\\w-]+(?=\\s*=(?!=))', 'attribute'], DOUBLE, NUMBER, WORD] }, comment: COMMENT },
  }),
  graphql: () => ({
    guess: true,
    words: { keyword: 'directive enum extend fragment implements input interface mutation on query repeatable scalar schema subscription type union', type: 'Boolean Float ID Int String', number: 'true false null' },
    modes: { root: { rules: [HASH, ['"""', 'string', '>doc'], DOUBLE, ['[$@]\\w+', 'attribute'], ['\\w+(?=\\s*:)', 'attribute'], NUMBER, WORD] }, doc: until('"""', 'string') },
  }),
  lua: () => ({
    guess: true,
    words: { keyword: 'and break do else elseif end for function goto if in local not or repeat return then until while', number: 'true false nil' },
    modes: { root: { rules: [['--\\[\\[', 'comment', '>remark'], ['--.*', 'comment'], ['\\[\\[', 'string', '>text'], DOUBLE, SINGLE, NUMBER, WORD] }, remark: until('\\]\\]', 'comment'), text: until('\\]\\]', 'string') },
  }),
  perl: () => ({
    guess: true,
    words: { keyword: 'and cmp continue do else elsif eq foreach for ge gt if last le local lt my ne next no not or our package print redo require return sub unless until use while xor' },
    modes: { root: { rules: [['^=[a-z]\\w*.*', 'comment', '>pod'], HASH_WORD, DOUBLE, SINGLE, ['[$@%][\\w:]+', 'attribute'], NUMBER, WORD] }, pod: until('^=cut\\b', 'comment') },
  }),
  r: () => ({
    guess: true,
    words: { keyword: 'break else for function if in next repeat return while library require', number: 'TRUE FALSE NULL NA Inf NaN' },
    modes: { root: { rules: [HASH, DOUBLE, SINGLE, NUMBER, ['[A-Za-z.][\\w.]*', 'word']] } },
  }),
  haskell: () => ({
    guess: true,
    words: { keyword: 'as case class data default deriving do else family forall foreign hiding if import in infix infixl infixr instance let module newtype of qualified then type where' },
    modes: { root: { rules: [['\\{-#.*?#-\\}', 'attribute'], ['\\{-', 'comment', '>remark'], ['--(?![^\\w\\s"\'(\\[-]).*', 'comment'], DOUBLE, ["'(?:[^'\\\\]|\\\\.)'", 'string'], NUMBER, ["[A-Za-z_][\\w']*", 'word']] }, remark: until('-\\}', 'comment') },
  }),
  clojure: () => ({
    words: { keyword: 'and case cond def defmacro defmethod defmulti defn defn- defprotocol defrecord do doseq fn for if if-let let loop ns or quote recur require throw try when when-let', number: 'true false nil' },
    modes: { root: { rules: [[';.*', 'comment'], ['"', 'string', '>text'], [':[\\w./*+!?-]+', 'attribute'], NUMBER, ['[A-Za-z*+!?<>=-][\\w*+!?<>=./-]*', 'word']] }, text: until('"', 'string', [ESCAPE]) },
  }),
  gherkin: () => ({
    modes: { root: { rules: [HASH_WORD, ['^\\s*(?:Feature|Background|Scenario(?: Outline)?|Examples|Rule):', 'keyword'], ['^\\s*(?:Given|When|Then|And|But|\\*)(?=\\s)', 'type'], ['^\\s*@.*', 'attribute'], DOUBLE, ['<[^>]+>', 'attribute'], ['\\b\\d+\\b', 'number']] } },
  }),
  markdown: () => ({
    modes: {
      root: { rules: [['^\\s*(?:```|~~~).*', 'string', '>fence'], ['^#{1,6}\\s.*', 'keyword'], ['<!--', 'comment', '>remark'], ['^\\s*(?:[-*+]|\\d+[.)])(?=\\s)', 'number'], ['^\\s*>', 'comment'], ['`[^`]+`', 'string'], ['!?\\[[^\\]]*\\](?=\\()', 'function'], ['(?<=\\])\\([^)]*\\)', 'attribute'], ['\\*\\*[^*]+\\*\\*|__[^_]+__', 'type']] },
      fence: until('^\\s*(?:```|~~~)\\s*$', 'string'),
      remark: until('-->', 'comment'),
    },
  }),
  diff: () => ({
    modes: { root: { rules: [['^(?:diff|index|---|\\+\\+\\+|rename|new file|deleted).*', 'keyword'], ['^@@.*', 'type'], ['^\\+.*', 'string'], ['^-.*', 'tag']] } },
  }),
};

export type Language = string;

const BY_EXTENSION: Record<string, string> = {
  javascript: 'js jsx mjs cjs',
  typescript: 'ts mts cts',
  tsx: 'tsx',
  json: 'json json5 jsonc webmanifest ipynb avsc har geojson',
  java: 'java',
  kotlin: 'kt kts',
  swift: 'swift swiftinterface',
  objectivec: 'm mm',
  c: 'c h cc cpp cxx hpp hh hxx ino cu glsl metal',
  csharp: 'cs csx',
  go: 'go',
  rust: 'rs',
  scala: 'scala sc sbt',
  groovy: 'groovy gradle jenkinsfile',
  dart: 'dart',
  php: 'php phtml',
  protobuf: 'proto',
  python: 'py pyi pyw bzl star',
  ruby: 'rb rake gemspec podspec ru',
  elixir: 'ex exs',
  shell: 'sh bash zsh fish ksh bats env',
  powershell: 'ps1 psm1 psd1',
  sql: 'sql ddl pgsql plsql',
  xml: 'xml svg plist xsd xsl xslt csproj fsproj vbproj props targets config resx storyboard xib pom wsdl',
  html: 'html htm xhtml vue svelte astro hbs handlebars mustache ejs erb jsp cshtml',
  css: 'css',
  scss: 'scss sass less',
  yaml: 'yml yaml',
  toml: 'toml',
  ini: 'ini cfg conf properties editorconfig gitconfig npmrc',
  hcl: 'tf tfvars hcl',
  graphql: 'graphql gql graphqls',
  lua: 'lua',
  perl: 'pl pm t',
  r: 'r rmd',
  haskell: 'hs lhs',
  clojure: 'clj cljs cljc edn',
  gherkin: 'feature',
  markdown: 'md markdown mdx',
  diff: 'diff patch',
  dockerfile: 'dockerfile',
  makefile: 'mk mak',
};
const BY_NAME: Record<string, string> = {
  dockerfile: 'dockerfile',
  containerfile: 'dockerfile',
  makefile: 'makefile',
  gnumakefile: 'makefile',
  jenkinsfile: 'groovy',
  gemfile: 'ruby',
  rakefile: 'ruby',
  podfile: 'ruby',
  fastfile: 'ruby',
  brewfile: 'ruby',
  vagrantfile: 'ruby',
  'cargo.lock': 'toml',
  'poetry.lock': 'toml',
  pipfile: 'toml',
  'bun.lock': 'json',
  'composer.lock': 'json',
  'podfile.lock': 'yaml',
  '.babelrc': 'json',
  '.eslintrc': 'json',
  '.prettierrc': 'json',
  '.env': 'shell',
  '.bashrc': 'shell',
  '.zshrc': 'shell',
  '.profile': 'shell',
  '.gitignore': 'shell',
  '.dockerignore': 'shell',
  codeowners: 'shell',
};
/** Names people write after ``` that aren't already a language or an extension. */
const ALIASES: Record<string, string> = { golang: 'go', console: 'shell', shellscript: 'shell', 'objective-c': 'objectivec', 'c++': 'c', 'c#': 'csharp', docker: 'dockerfile', terraform: 'hcl', text: '', plaintext: '', plain: '' };

const extensions = new Map(Object.entries(BY_EXTENSION).flatMap(([language, list]) => list.split(' ').map((ext) => [ext, language] as const)));

export function languageForPath(path: string): Language | undefined {
  const name = path.slice(path.lastIndexOf('/') + 1).toLowerCase();
  if (Object.hasOwn(BY_NAME, name)) return BY_NAME[name];
  if (/^(dockerfile|makefile|\.env)\b/.test(name)) return BY_NAME[name.split('.')[name.startsWith('.') ? 1 : 0]] ?? 'shell';
  return name.includes('.') ? extensions.get(name.slice(name.lastIndexOf('.') + 1)) : undefined;
}

/** For the info string of a fenced code block. */
export function languageForName(name: string): Language | undefined {
  const key = name.trim().split(/[\s{,:]/, 1)[0].toLowerCase();
  if (Object.hasOwn(ALIASES, key)) return ALIASES[key] || undefined;
  return Object.hasOwn(grammars, key) ? key : extensions.get(key);
}

const NAMES: Record<string, string> = {
  javascript: 'JavaScript', typescript: 'TypeScript', tsx: 'TypeScript', json: 'JSON', objectivec: 'Objective-C', c: 'C/C++', csharp: 'C#', php: 'PHP', protobuf: 'Protocol Buffers',
  powershell: 'PowerShell', sql: 'SQL', xml: 'XML', html: 'HTML', css: 'CSS', scss: 'SCSS', yaml: 'YAML', toml: 'TOML', ini: 'Config', hcl: 'Terraform', graphql: 'GraphQL',
};
export const languageLabel = (language: Language) => NAMES[language] ?? language[0].toUpperCase() + language.slice(1);
export const languageNames = () => Object.keys(grammars);

const compiled = new Map<Language, CompiledGrammar>();
/** Grammars are built the first time a language is seen. */
export function grammarFor(language: Language | undefined): CompiledGrammar | undefined {
  if (!language) return undefined;
  let grammar = compiled.get(language);
  if (!grammar) compiled.set(language, (grammar = compile(grammars[language]())));
  return grammar;
}
