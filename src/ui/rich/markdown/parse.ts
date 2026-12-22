import { Marked, type Token, type Tokens } from 'marked';

import type { Account } from '@/api/models';
import { links } from '@/lib/links';
import { isCommitHash, resolveImage, resolveLink, type ImageTarget, type LinkTarget, type RepoContext } from './targets';

/**
 * Turns Markdown into a small tree that has no way to express anything unsafe: text, known styles
 * and links or images that have already been checked. Raw HTML never survives as HTML.
 */
export interface TextStyle {
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  underline?: boolean;
  code?: boolean;
  link?: LinkTarget;
}
export type Inline =
  | ({ type: 'text'; text: string; mention?: boolean } & TextStyle)
  | { type: 'image'; image?: ImageTarget; alt: string; link?: LinkTarget }
  | { type: 'break' };
export type Block =
  | { type: 'paragraph'; content: Inline[] }
  | { type: 'heading'; level: number; content: Inline[] }
  | { type: 'code'; text: string; language?: string; suggestion: boolean }
  | { type: 'quote'; blocks: Block[] }
  | { type: 'list'; items: ListItem[] }
  | { type: 'table'; align: ('left' | 'center' | 'right' | null)[]; header: Inline[][]; rows: Inline[][][] }
  | { type: 'rule' };
export interface ListItem {
  marker: string;
  /** Position among all task items in the text, which is what onToggleTask reports. */
  task?: { index: number; checked: boolean };
  blocks: Block[];
}

export interface MarkdownContext {
  repo?: RepoContext;
  /** Bitbucket's rendering of the same text. Only names are read from it: raw text has bare IDs. */
  html?: string;
  people?: readonly (Account | null | undefined)[];
}

/** Longer texts are cut: nobody reads a book in a comment, and parsing it would freeze the app. */
export const MAX_LENGTH = 300_000;
const MAX_DEPTH = 10;
/** Thousands of unclosed tags would otherwise be walked again for every one that follows. */
const MAX_OPEN_TAGS = 20;

/** Rows shorter than the header are filled in, so a wide one can turn a page of text into millions of cells. */
const MAX_CELLS = 100_000;
/**
 * Finding emphasis and links reads the rest of the paragraph again for every piece it finds, and all of
 * it again for every level of nesting. After this many characters in total, the rest stays plain text.
 */
const MAX_INLINE_WORK = 20_000_000;
let inlineWork = 0;
/** Fifty quotes or bullets in front of one line. Those after them only cost time. */
const TOO_NESTED = /^((?:[ \t]*(?:>|[-*+](?=[ \t]))){50})(?:[ \t]*(?:>|[-*+](?=[ \t])))+/gm;

const marked = new Marked({
  gfm: true,
  // Returning false carries on as usual; undefined leaves the text as it is.
  tokenizer: {
    // The first thing tried on every piece of text within a paragraph.
    escape(src) {
      inlineWork += src.length;
      return inlineWork > MAX_INLINE_WORK ? { type: 'escape', raw: src, text: src } : false;
    },
    // Both also search ahead for the closing mark, which costs several times as much.
    emStrong(src) {
      if (src[0] === '*' || src[0] === '_') inlineWork += src.length * 5;
      return false;
    },
    del(src) {
      if (src[0] === '~') inlineWork += src.length * 10;
      return false;
    },
    table(src) {
      const line = /^.*\n {0,3}[|:-][ |:-]*(?:\n|$)/.exec(src)?.[0];
      if (!line) return undefined;
      const columns = line.slice(0, line.indexOf('\n')).split('|').length;
      return columns > 50 && columns * rowsIn(src) > MAX_CELLS ? undefined : false;
    },
  },
});
function rowsIn(src: string): number {
  let rows = 0;
  for (let at = 0; at >= 0 && src[at] !== '\n'; at = src.indexOf('\n', at) + 1 || -1) rows++;
  return rows;
}

export function parseMarkdown(source: string, context: MarkdownContext = {}): Block[] {
  const text = source.slice(0, MAX_LENGTH).replace(TOO_NESTED, '$1');
  let tokens: Token[];
  inlineWork = 0;
  try {
    tokens = marked.lexer(text);
  } catch {
    return [{ type: 'paragraph', content: [{ type: 'text', text }] }];
  }
  return new Converter(context).blocks(tokens, 0);
}

class Converter {
  private tasks = 0;
  private readonly names = new Map<string, string>();
  private readonly emoji = new Map(Object.entries(EMOJI));

  constructor(private readonly context: MarkdownContext) {
    for (const person of context.people ?? []) {
      if (person?.account_id) this.names.set(person.account_id, person.display_name);
      if (person) this.names.set(person.uuid, person.display_name);
    }
    for (const [, id, name] of (context.html ?? '').matchAll(/<span class="ap-mention[^>]*?data-atlassian-id="([^"]+)"[^>]*>@?([^<]+)</g)) this.names.set(id, decodeEntities(name));
    for (const [, alt, code] of (context.html ?? '').matchAll(/<img class="emoji"[^>]*? alt="([^"]+)"[^>]*? title="(:[^"]+:)"/g)) this.emoji.set(code, decodeEntities(alt));
  }

  blocks(tokens: Token[], depth: number): Block[] {
    if (depth > MAX_DEPTH) {
      const text = tokens.map((t) => t.raw).join('').trim();
      return text ? [{ type: 'paragraph', content: [{ type: 'text', text }] }] : [];
    }
    return tokens.flatMap((token) => this.block(token as Tokens.Generic, depth));
  }

  private block(token: Tokens.Generic, depth: number): Block[] {
    switch (token.type) {
      case 'heading':
        return [{ type: 'heading', level: token.depth, content: this.inline(token.tokens ?? []) }];
      case 'paragraph':
      case 'text': {
        const content = this.inline(token.tokens ?? [token as Token]);
        // Bitbucket's editor writes a zero-width character for an empty line.
        const empty = content.every((c) => c.type === 'break' || (c.type === 'text' && /^[\s\u200b\u200c]*$/.test(c.text)));
        return empty ? [] : [{ type: 'paragraph', content }];
      }
      case 'code': {
        const info = (token.lang ?? '').trim();
        return [{ type: 'code', text: token.text, language: info || undefined, suggestion: /^suggestion\b/.test(info) }];
      }
      case 'blockquote':
        return [{ type: 'quote', blocks: this.blocks(token.tokens ?? [], depth + 1) }];
      case 'list':
        return [
          {
            type: 'list',
            items: (token as Tokens.List).items.map((item, i): ListItem => {
              const task = item.task ? { index: this.tasks++, checked: !!item.checked } : undefined;
              return { marker: token.ordered ? `${Number(token.start || 1) + i}.` : '•', task, blocks: this.blocks(item.tokens, depth + 1) };
            }),
          },
        ];
      case 'table': {
        const table = token as Tokens.Table;
        return [{ type: 'table', align: table.align, header: table.header.map((c) => this.inline(c.tokens)), rows: table.rows.map((r) => r.map((c) => this.inline(c.tokens))) }];
      }
      case 'hr':
        return [{ type: 'rule' }];
      case 'html':
        return this.htmlBlock(token.raw);
      default:
        return []; // blank lines and link definitions
    }
  }

  /** Keeps the text and images of a chunk of HTML, which READMEs use to centre logos. */
  private htmlBlock(raw: string): Block[] {
    const heading = /^\s*<h([1-6])\b/i.exec(raw);
    const text = raw.replace(/<!--[\s\S]*?(?:-->|$)/g, '').replace(/<(script|style|template|iframe|object|svg)\b[\s\S]*?(?:<\/\1\s*>|$)/gi, '');
    return text
      .split(/<\/(?:p|div|h[1-6]|li|tr|summary)\s*>/i)
      .flatMap((part): Block[] => {
        const content = trim(this.inline(marked.Lexer.lexInline(part.trim(), marked.defaults)));
        if (!content.length) return [];
        return [heading ? { type: 'heading', level: Number(heading[1]), content } : { type: 'paragraph', content }];
      });
  }

  inline(tokens: Token[]): Inline[] {
    const out: Inline[] = [];
    this.walk(tokens as Tokens.Generic[], {}, out, 0);
    return joinText(out).flatMap((run) => (run.type === 'text' ? this.linkify(run) : [run]));
  }

  private walk(tokens: Tokens.Generic[], outer: TextStyle, out: (Inline & { literal?: boolean })[], depth: number) {
    // Inline HTML arrives as separate opening and closing tokens around ordinary ones.
    const open: { tag: string; style: TextStyle }[] = [];
    for (const token of tokens) {
      const style = open.reduce<TextStyle>((sum, tag) => ({ ...sum, ...tag.style }), outer);
      const nested = (extra: TextStyle) =>
        depth > MAX_DEPTH ? void out.push({ type: 'text', text: token.raw, ...style }) : this.walk(token.tokens ?? [], { ...style, ...extra }, out, depth + 1);
      switch (token.type) {
        case 'strong':
          nested({ bold: true });
          break;
        case 'em':
          nested({ italic: true });
          break;
        case 'del':
          nested({ strike: true });
          break;
        case 'codespan':
          out.push({ type: 'text', text: token.text, ...style, code: true });
          break;
        case 'link':
          nested({ link: resolveLink(decodeEntities(token.href), this.context.repo) ?? style.link });
          break;
        case 'image':
          out.push({ type: 'image', image: resolveImage(decodeEntities(token.href), this.context.repo), alt: decodeEntities(token.text), link: style.link });
          break;
        case 'br':
          out.push({ type: 'break' });
          break;
        case 'escape':
          out.push({ type: 'text', text: decodeEntities(token.text), ...style, literal: true });
          break;
        case 'html':
          this.htmlTag(token.raw, open, style, out);
          break;
        case 'checkbox':
          break;
        default:
          if (token.tokens) nested({});
          else out.push({ type: 'text', text: joinLines(decodeEntities(token.text ?? token.raw)), ...style });
      }
    }
  }

  private htmlTag(raw: string, open: { tag: string; style: TextStyle }[], style: TextStyle, out: Inline[]) {
    const match = /^<(\/?)([a-z][a-z0-9-]*)\b([\s\S]*?)\/?>$/i.exec(raw);
    if (!match) {
      if (!raw.startsWith('<!--')) out.push({ type: 'text', text: decodeEntities(raw), ...style });
      return;
    }
    const [, closing, name, attributes] = match;
    const tag = name.toLowerCase();
    if (!HTML_TAGS.has(tag)) {
      // Not HTML at all, like the <String> in List<String>.
      out.push({ type: 'text', text: raw, ...style });
    } else if (closing) {
      const index = open.findLastIndex((o) => o.tag === tag);
      if (index >= 0) open.splice(index, 1);
    } else if (tag === 'br') out.push({ type: 'break' });
    else if (tag === 'img') {
      const src = attribute(attributes, 'src');
      if (src) out.push({ type: 'image', image: resolveImage(src, this.context.repo), alt: attribute(attributes, 'alt') ?? '', link: style.link });
    } else if (open.length >= MAX_OPEN_TAGS) return;
    else if (tag === 'a') {
      const href = attribute(attributes, 'href');
      open.push({ tag, style: { link: href ? resolveLink(href, this.context.repo) : undefined } });
    } else if (TAG_STYLES[tag]) open.push({ tag, style: TAG_STYLES[tag] });
  }

  /** Mentions, emoji, #123 and commit hashes, none of which Markdown itself knows about. */
  private linkify({ literal, ...run }: Extract<Inline, { type: 'text' }> & { literal?: boolean }): Inline[] {
    if (run.code || literal) return [run];
    // Left behind by Bitbucket's editor after smart links and resized images.
    const text = run.text.replace(/\{:\s*data-[^{}]*\}/g, '');
    const out: Inline[] = [];
    let last = 0;
    const plain = (end: number) => {
      if (end > last) out.push({ ...run, text: text.slice(last, end) });
    };
    for (const match of text.matchAll(PATTERNS)) {
      const [whole, mention, pullRequest, hash] = match;
      const at = match.index;
      let piece: Inline | undefined;
      if (mention) {
        const name = this.names.get(mention);
        piece = { ...run, text: `@${name ?? 'someone'}`, mention: true };
      } else if (whole.startsWith(':')) {
        const emoji = this.emoji.get(whole);
        if (emoji) piece = { ...run, text: emoji };
      } else if (this.context.repo && !run.link) {
        const { workspace, repo } = this.context.repo;
        if (pullRequest) piece = { ...run, link: { kind: 'app', href: links.pullRequest({ workspace, repo }, Number(pullRequest)) }, text: whole };
        else if (hash && isCommitHash(hash)) piece = { ...run, link: { kind: 'app', href: links.commit({ workspace, repo }, hash) }, text: hash.length === 40 ? hash.slice(0, 12) : hash };
      }
      if (!piece) continue;
      plain(at);
      out.push(piece);
      last = at + whole.length;
    }
    plain(text.length);
    return out;
  }
}

/** Lines become spaces. Not a regular expression, which would crawl through a long run of spaces. */
const joinLines = (text: string) =>
  text
    .split('\n')
    .map((line, i, lines) => {
      const start = i ? line.trimStart() : line;
      return i < lines.length - 1 ? start.trimEnd() : start;
    })
    .join(' ');

const PATTERNS = /@\{(\{[\w-]+\}|[\w:-]+)\}|:[a-z0-9_+-]+:|(?<![\w/&#])#(\d{1,7})\b|(?<![\w/.@#-])([0-9a-f]{7,40})(?![\w/@-]|\.\w)/g;

/** Merges runs that look the same, so patterns split by the lexer are found and fewer views are made. */
function joinText(runs: (Inline & { literal?: boolean })[]): (Inline & { literal?: boolean })[] {
  const out: (Inline & { literal?: boolean })[] = [];
  for (const run of runs) {
    const last = out[out.length - 1];
    if (run.type === 'text' && last?.type === 'text' && STYLE_KEYS.every((k) => run[k] === last[k]) && !run.literal && !last.literal) last.text += run.text;
    else if (run.type !== 'text' || run.text) out.push({ ...run });
  }
  return out;
}
const STYLE_KEYS = ['bold', 'italic', 'strike', 'underline', 'code', 'link'] as const;

function trim(content: Inline[]): Inline[] {
  const blank = (c: Inline | undefined) => !!c && (c.type === 'break' || (c.type === 'text' && !c.text.trim()));
  let start = 0;
  let end = content.length;
  while (blank(content[start])) start++;
  while (end > start && blank(content[end - 1])) end--;
  return content.slice(start, end);
}

const TAG_STYLES: Record<string, TextStyle> = {
  b: { bold: true },
  strong: { bold: true },
  summary: { bold: true },
  i: { italic: true },
  em: { italic: true },
  s: { strike: true },
  del: { strike: true },
  strike: { strike: true },
  u: { underline: true },
  ins: { underline: true },
  code: { code: true },
  kbd: { code: true },
  samp: { code: true },
  tt: { code: true },
};
/** Tags that are dropped, keeping what they contain. Anything else in angle brackets is text. */
const HTML_TAGS = new Set(
  `${Object.keys(TAG_STYLES).join(' ')} a abbr article aside audio base blockquote body br button caption center cite col colgroup dd details dfn div dl dt embed fieldset figcaption figure font footer form frame h1 h2 h3 h4 h5 h6 head header hr html iframe img input label legend li link main mark meta nav noscript object ol optgroup option p param picture pre q script section select small source span style sub sup svg table tbody td template textarea tfoot th thead title tr track ul var video wbr`.split(' '),
);

function attribute(attributes: string, name: string): string | undefined {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i').exec(attributes);
  return match ? decodeEntities(match[1] ?? match[2] ?? match[3]) : undefined;
}

const ENTITIES: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', copy: '©', reg: '®', trade: '™', hellip: '…', mdash: '—', ndash: '–', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
  bull: '•', middot: '·', times: '×', rarr: '→', larr: '←', uarr: '↑', darr: '↓', check: '✓', deg: '°', euro: '€', pound: '£', laquo: '«', raquo: '»',
};
export function decodeEntities(text: string): string {
  if (!text.includes('&')) return text;
  return text.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]+\d*));/gi, (whole, hex?: string, decimal?: string, name?: string) => {
    if (name) return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : whole;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : '\ufffd';
  });
}

/** For previews; saved comments carry their emoji in Bitbucket's HTML. */
const EMOJI: Record<string, string> = {
  ':smile:': '😄', ':slight_smile:': '🙂', ':laughing:': '😆', ':wink:': '😉', ':joy:': '😂', ':thinking:': '🤔', ':cry:': '😢', ':heart:': '❤️', ':thumbsup:': '👍', ':+1:': '👍',
  ':thumbsdown:': '👎', ':-1:': '👎', ':clap:': '👏', ':wave:': '👋', ':pray:': '🙏', ':ok_hand:': '👌', ':muscle:': '💪', ':eyes:': '👀', ':tada:': '🎉', ':rocket:': '🚀', ':fire:': '🔥',
  ':sparkles:': '✨', ':star:': '⭐', ':bug:': '🐛', ':construction:': '🚧', ':memo:': '📝', ':lock:': '🔒', ':bulb:': '💡', ':warning:': '⚠️', ':white_check_mark:': '✅', ':heavy_check_mark:': '✔️', ':x:': '❌', ':question:': '❓', ':100:': '💯',
};

/** Checks or unchecks the nth task item, counting as the renderer does. */
export function setTask(source: string, index: number, checked: boolean): string {
  let seen = -1;
  let fence: string | undefined;
  return source
    .split('\n')
    .map((line) => {
      const marker = /^[\s>]*(?:(?:[-*+]|\d+[.)])\s+)?(`{3,}|~{3,})/.exec(line)?.[1];
      if (marker && (!fence || (marker[0] === fence[0] && marker.length >= fence.length))) fence = fence ? undefined : marker;
      if (fence) return line;
      return line.replace(/^([\s>]*(?:[-*+]|\d+[.)])\s+\[)[ xX](?=\]\s)/, (whole, before: string) => (++seen === index ? `${before}${checked ? 'x' : ' '}` : whole));
    })
    .join('\n');
}
