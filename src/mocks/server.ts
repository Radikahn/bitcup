import { API_ORIGIN, type Page, type Transport, type TransportResponse } from '@/api/client';
import { compileFilter, sortBy } from './filter';

export interface MockRequest {
  method: string;
  params: Record<string, string>;
  /** Last value wins; use `queryAll` for repeated params like ?state=OPEN&state=MERGED. */
  query: Record<string, string | undefined>;
  queryAll(name: string): string[];
  /** Parsed JSON, or an object of fields for form posts. */
  body: any;
  url: string;
  /** Request headers, keys lower-cased. */
  headers: Record<string, string>;
}
/** Return plain data for a 200 JSON response, or build others with the helpers below. */
export type MockHandler = (request: MockRequest) => unknown;

export class MockResponse {
  constructor(
    readonly status: number,
    readonly body: string,
    readonly headers: Record<string, string> = {},
  ) {}
}
export const created = (data: unknown) => new MockResponse(201, JSON.stringify(data));
export const noContent = () => new MockResponse(204, '');
export const text = (body: string, contentType = 'text/plain') => new MockResponse(200, body, { 'content-type': contentType });
/** Throw this from a handler: `throw fail(404, 'No such branch')`. */
export const fail = (status: number, message: string, fields?: Record<string, string[]>) =>
  new MockResponse(status, JSON.stringify({ type: 'error', error: { message, fields } }));

interface Route {
  method: string;
  template: string;
  pattern: RegExp;
  names: string[];
  handler: MockHandler;
}

/**
 * Router for the in-app Bitbucket. Templates use the spec's own syntax,
 * e.g. '/repositories/{workspace}/{repo_slug}/src/{commit}/{path}'; a trailing `{path}`
 * also matches slashes. spec-test.ts checks every template against Bitbucket's real API.
 */
export class MockServer {
  readonly routes: Route[] = [];

  on(method: 'GET' | 'POST' | 'PUT' | 'DELETE', template: string, handler: MockHandler): this {
    const names: string[] = [];
    const source = template.replace(/\{([^}]+)\}/g, (_, name: string, offset: number) => {
      names.push(name);
      return name === 'path' && offset + name.length + 2 === template.length ? '(.*)' : '([^/]+)';
    });
    this.routes.push({ method, template, pattern: new RegExp(`^${source}/?$`), names, handler });
    return this;
  }

  handle(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): MockResponse {
    const [rawPath, search = ''] = url.replace(`${API_ORIGIN}/2.0`, '').split('?');
    const pairs = search
      .split('&')
      .filter(Boolean)
      .map((p) => p.split('=').map((v) => decodeURIComponent(v.replace(/\+/g, ' '))) as [string, string]);
    // Fewest parameters first, so literal segments beat placeholders.
    const matches = this.routes
      .map((route) => ({ route, match: route.pattern.exec(rawPath) }))
      .filter((m) => m.match)
      .sort((a, b) => a.route.names.length - b.route.names.length);
    const hit = matches.find((m) => m.route.method === method);
    if (!hit) return fail(matches.length ? 405 : 404, matches.length ? 'Method not allowed' : 'Resource not found');
    const params = Object.fromEntries(hit.route.names.map((n, i) => [n, decodeURIComponent(hit.match![i + 1])]));
    try {
      const result = hit.route.handler({
        method,
        params,
        url,
        body,
        headers: Object.fromEntries(Object.entries(headers).map(([name, value]) => [name.toLowerCase(), value])),
        query: Object.fromEntries(pairs),
        queryAll: (name) => pairs.filter(([k]) => k === name).map(([, v]) => v),
      });
      return result instanceof MockResponse ? result : new MockResponse(200, JSON.stringify(result));
    } catch (error) {
      if (error instanceof MockResponse) return error;
      return fail(400, error instanceof Error ? error.message : String(error));
    }
  }

  transport(latencyMs = 0): Transport {
    return async (url, init) => {
      if (latencyMs) await new Promise((resolve) => setTimeout(resolve, latencyMs));
      if (init.signal?.aborted) throw new Error('Aborted');
      let body: unknown = init.body;
      if (typeof init.body === 'string') {
        try {
          body = JSON.parse(init.body);
        } catch {
          // Plain text body: hand it over as is.
        }
      } else if (init.body instanceof Uint8Array) {
        body = init.body;
      } else if (init.body) {
        body = formFields(init.body);
      }
      const response = this.handle(init.method, url, body, init.headers);
      return {
        status: response.status,
        headers: { get: (name) => response.headers[name.toLowerCase()] ?? null },
        text: async () => response.body,
      } satisfies TransportResponse;
    };
  }
}

function formFields(form: FormData): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  // React Native's FormData only exposes its parts through getParts().
  const parts = (form as unknown as { getParts?(): { fieldName: string; string?: string }[] }).getParts?.();
  if (parts) for (const part of parts) out[part.fieldName] = part.string ?? part;
  else (form as unknown as { forEach(cb: (v: unknown, k: string) => void): void }).forEach((v, k) => (out[k] = v));
  return out;
}

/** Applies `q`, `sort`, `page` and `pagelen` the way Bitbucket does. */
export function paginate<T>(items: T[], request: MockRequest, defaults: { sort?: string; pagelen?: number } = {}): Page<T> {
  const { q, page: pageParam, pagelen: lenParam } = request.query;
  const sort = request.query.sort ?? defaults.sort;
  let result = q ? items.filter(compileFilter(q)) : items;
  if (sort) result = sortBy(result, sort);
  const page = Number(pageParam ?? 1);
  const pagelen = Math.min(100, Number(lenParam ?? defaults.pagelen ?? 10));
  const end = page * pagelen;
  const base = request.url.replace(/([?&])page=\d+&?/, '$1').replace(/[?&]$/, '');
  return {
    values: result.slice(end - pagelen, end),
    page,
    pagelen,
    size: result.length,
    ...(end < result.length ? { next: `${base}${base.includes('?') ? '&' : '?'}page=${page + 1}` } : {}),
  };
}
