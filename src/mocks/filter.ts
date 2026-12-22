/**
 * Evaluates the parts of Bitbucket's `q=` language the app uses:
 * = != ~ !~ > >= < <= IN, NOT IN, AND, OR, parentheses, strings, numbers, booleans, null, dates.
 */
type Value = string | number | boolean | null;
const TOKEN = /\s*("(?:[^"\\]|\\.)*"|!=|!~|>=|<=|[=~<>(),]|[^\s=~<>(),!]+)/y;

function tokenize(input: string): string[] {
  const tokens: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < input.trimEnd().length) {
    const match = TOKEN.exec(input);
    if (!match) throw new Error(`Invalid query: ${input}`);
    tokens.push(match[1]);
  }
  return tokens;
}

function literal(token: string): Value {
  if (token.startsWith('"')) return token.slice(1, -1).replace(/\\(.)/g, '$1');
  if (token === 'null') return null;
  if (token === 'true' || token === 'false') return token === 'true';
  return /^-?\d+(\.\d+)?$/.test(token) ? Number(token) : token; // bare dates stay strings
}

/** Reads "a.b.c", fanning out over arrays so `reviewers.uuid = "x"` matches any reviewer. */
function read(object: unknown, path: string[]): unknown[] {
  if (Array.isArray(object)) return object.flatMap((o) => read(o, path));
  if (!path.length) return [object ?? null];
  return read((object as Record<string, unknown> | null | undefined)?.[path[0]], path.slice(1));
}

function test(actual: unknown, op: string, expected: Value): boolean {
  if (op === '=') return actual === expected;
  if (op === '~') return typeof actual === 'string' && actual.toLowerCase().includes(String(expected).toLowerCase());
  if (actual === null || expected === null) return false;
  const bothDates = typeof actual === 'string' && typeof expected === 'string' && !Number.isNaN(Date.parse(actual)) && !Number.isNaN(Date.parse(expected));
  const [x, y] = bothDates ? [Date.parse(actual as string), Date.parse(expected as string)] : [actual as number, expected as number];
  return op === '>' ? x > y : op === '>=' ? x >= y : op === '<' ? x < y : x <= y;
}

export function compileFilter(q: string): (item: unknown) => boolean {
  const tokens = tokenize(q);
  let pos = 0;
  const peekWord = () => tokens[pos]?.toUpperCase();

  const or = (): ((item: unknown) => boolean) => {
    let left = and();
    while (peekWord() === 'OR') {
      pos++;
      const l = left;
      const r = and();
      left = (item) => l(item) || r(item);
    }
    return left;
  };
  const and = (): ((item: unknown) => boolean) => {
    let left = term();
    while (peekWord() === 'AND') {
      pos++;
      const l = left;
      const r = term();
      left = (item) => l(item) && r(item);
    }
    return left;
  };
  const term = (): ((item: unknown) => boolean) => {
    if (tokens[pos] === '(') {
      pos++;
      const inner = or();
      pos++; // )
      return inner;
    }
    const field = tokens[pos++].split('.');
    let op = tokens[pos++].toUpperCase();
    if (op === 'NOT') op = `NOT ${tokens[pos++].toUpperCase()}`;
    if (op === 'IN' || op === 'NOT IN') {
      pos++; // (
      const options: Value[] = [];
      while (tokens[pos] !== ')') {
        if (tokens[pos] !== ',') options.push(literal(tokens[pos]));
        pos++;
      }
      pos++;
      const isIn = (item: unknown) => read(item, field).some((v) => options.includes(v as Value));
      return op === 'IN' ? isIn : (item) => !isIn(item);
    }
    const expected = literal(tokens[pos++]);
    if (op === '!=') return (item) => !read(item, field).some((v) => test(v, '=', expected));
    if (op === '!~') return (item) => !read(item, field).some((v) => test(v, '~', expected));
    return (item) => read(item, field).some((v) => test(v, op, expected));
  };

  const compiled = or();
  if (pos < tokens.length) throw new Error(`Invalid query near "${tokens[pos]}"`);
  return compiled;
}

export function sortBy<T>(items: T[], sort: string): T[] {
  const descending = sort.startsWith('-');
  const path = sort.replace(/^-/, '').split('.');
  return [...items].sort((a, b) => {
    const x = read(a, path)[0] as string | number;
    const y = read(b, path)[0] as string | number;
    const order = x === y ? 0 : x === null ? -1 : y === null ? 1 : x < y ? -1 : 1;
    return descending ? -order : order;
  });
}
