import { errorFromResponse, networkError, notFound, unreadableReply } from './errors';

export const API_ORIGIN = 'https://api.bitbucket.org';
const API_BASE = `${API_ORIGIN}/2.0`;

export type RequestBody = string | FormData | Uint8Array;

/** The slice of `fetch` the client needs. `fetch` satisfies it, and so does the demo server. */
export type Transport = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: RequestBody; signal?: AbortSignal; redirect?: 'manual'; credentials?: 'omit' },
) => Promise<TransportResponse>;

export interface TransportResponse {
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

export type QueryValue = string | number | boolean | undefined | null | (string | number)[];
export interface RequestOptions {
  query?: Record<string, QueryValue>;
  signal?: AbortSignal;
  /** Send no credentials, for public endpoints that reject API tokens (/hook_events). */
  anonymous?: boolean;
  /** Get a redirect back instead of following it, e.g. to fetch a signed download without our credentials. */
  redirect?: 'manual';
}

export interface Page<T> {
  values: T[];
  next?: string;
  size?: number;
  page?: number;
  pagelen?: number;
}

export interface Credentials {
  /** Full Authorization header value, or null in demo mode. */
  getAuthorization(): Promise<string | null>;
  /**
   * Called once after a 401, with the Authorization header that was refused. Return true if there are
   * newer credentials and the request should be replayed; false if the session is over. Throw when
   * they couldn't be renewed right now.
   */
  onUnauthorized(authorization: string | null): Promise<boolean>;
}

/**
 * Builds an API path with every interpolated value encoded.
 *   path`/repositories/${workspace}/${repo}/commit/${hash}`
 */
export function path(strings: TemplateStringsArray, ...values: (string | number)[]): string {
  return strings.reduce((out, s, i) => out + s + (i < values.length ? encodeURIComponent(String(values[i])) : ''), '');
}

/** Encodes a repository file path, keeping its slashes. */
export function encodeFilePath(filePath: string): string {
  return filePath.split('/').map(encodeURIComponent).join('/');
}

export function buildUrl(pathOrUrl: string, query?: RequestOptions['query']): string {
  let url: string;
  if (pathOrUrl.startsWith('https://') || pathOrUrl.startsWith('http://')) {
    // `next` links are absolute. Never send credentials to another host.
    if (!pathOrUrl.startsWith(`${API_ORIGIN}/`)) throw new Error(`Refusing to call ${pathOrUrl}`);
    url = pathOrUrl;
  } else {
    url = API_BASE + pathOrUrl;
  }
  // `..` survives encoding, and climbing out of /hooks/.. would make this a request about the whole
  // repository. No name is one, but a link from outside the app can say so.
  if (/\/\.\.?(\/|$)/.test(url.split(/[?#]/, 1)[0])) throw notFound();
  const parts: string[] = [];
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value === undefined || value === null || value === '') continue;
    // Repeated params are how Bitbucket takes lists, e.g. ?state=OPEN&state=MERGED
    for (const v of Array.isArray(value) ? value : [value]) parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(v))}`);
  }
  return parts.length ? `${url}${url.includes('?') ? '&' : '?'}${parts.join('&')}` : url;
}

export class BitbucketClient {
  constructor(
    private readonly credentials: Credentials,
    private readonly transport: Transport = fetch as unknown as Transport,
  ) {}

  get<T>(p: string, options?: RequestOptions): Promise<T> {
    return this.json<T>('GET', p, undefined, options);
  }
  /** Raw text, for diffs, file contents and logs. */
  async getText(p: string, options?: RequestOptions): Promise<string> {
    return (await this.send('GET', p, undefined, options)).text();
  }
  post<T = void>(p: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.json<T>('POST', p, body, options);
  }
  put<T = void>(p: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.json<T>('PUT', p, body, options);
  }
  delete<T = void>(p: string, options?: RequestOptions): Promise<T> {
    return this.json<T>('DELETE', p, undefined, options);
  }

  /** Follows `next` until done or `limit` is reached. Prefer usePagedQuery for anything unbounded. */
  async getAll<T>(p: string, options?: RequestOptions, limit = 500): Promise<T[]> {
    const out: T[] = [];
    const seen = new Set<string>();
    let next: string | undefined = p;
    let query = options?.query;
    while (next && !seen.has(next) && out.length < limit) {
      seen.add(next);
      const page: Page<T> = await this.get<Page<T>>(next, { ...options, query });
      out.push(...page.values);
      next = page.next;
      query = undefined; // `next` already carries the query
    }
    return out;
  }

  /** Use when the raw response matters (status 202, Location header, ETag). */
  async send(method: string, p: string, body?: unknown, options?: RequestOptions, headers: Record<string, string> = {}): Promise<TransportResponse> {
    const url = buildUrl(p, options?.query);
    let authorization: string | null = null;
    const fail = (error: unknown): never => {
      throw options?.signal?.aborted ? error : networkError();
    };
    const attempt = async (): Promise<TransportResponse> => {
      // no-store: the system's cache isn't kept per account, so it must never answer.
      const requestHeaders: Record<string, string> = { Accept: 'application/json', 'Cache-Control': 'no-store', ...headers };
      authorization = options?.anonymous ? null : await this.credentials.getAuthorization();
      if (authorization) requestHeaders.Authorization = authorization;
      let payload: RequestBody | undefined;
      if (body instanceof FormData || body instanceof Uint8Array) {
        payload = body; // fetch sets the multipart boundary; raw bytes bring their own Content-Type
      } else if (body !== undefined) {
        payload = typeof body === 'string' ? body : JSON.stringify(body);
        requestHeaders['Content-Type'] ??= 'application/json';
      }
      try {
        // No cookies: the system's jar is shared by every account.
        const response = await this.transport(url, { method, headers: requestHeaders, body: payload, signal: options?.signal, redirect: options?.redirect, credentials: 'omit' });
        return { status: response.status, headers: response.headers, text: () => response.text().catch(fail) };
      } catch (error) {
        return fail(error);
      }
    };

    let response = await attempt();
    if (response.status === 401 && !options?.anonymous && (await this.credentials.onUnauthorized(authorization))) response = await attempt();
    if (response.status >= 400) {
      // Refusing an anonymous request says nothing about the session, and a 401 would end it.
      const status = options?.anonymous && response.status === 401 ? 403 : response.status;
      throw errorFromResponse(status, await response.text(), response.headers.get('Retry-After'));
    }
    return response;
  }

  /** For native loaders that do their own networking (expo-image, file downloads). They can't reach the demo's files. */
  async mediaSource(p: string): Promise<{ uri: string; headers: Record<string, string> }> {
    const authorization = await this.credentials.getAuthorization();
    if (!authorization) throw notFound();
    return { uri: buildUrl(p), headers: { Authorization: authorization } };
  }

  private async json<T>(method: string, p: string, body?: unknown, options?: RequestOptions): Promise<T> {
    const text = await (await this.send(method, p, body, options)).text();
    try {
      return (text ? JSON.parse(text) : undefined) as T;
    } catch {
      throw unreadableReply();
    }
  }
}
