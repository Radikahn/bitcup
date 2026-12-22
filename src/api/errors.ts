export type ApiErrorKind =
  | 'network' // no response at all
  | 'unauthorized' // 401: token expired or revoked
  | 'forbidden' // 403: missing scope or repository permission
  | 'not-found' // 404/410: Bitbucket also uses 404 for things you can't see
  | 'conflict' // 409
  | 'rate-limited' // 429
  | 'invalid' // 400/422: field errors live in `fields`
  | 'server'; // 5xx, and 555 (Bitbucket's "timed out while computing")

/** Every failed request surfaces as an ApiError; screens never see raw fetch errors. */
export class ApiError extends Error {
  readonly name = 'ApiError';
  constructor(
    readonly kind: ApiErrorKind,
    message: string,
    readonly status = 0,
    readonly fields: Record<string, string[]> = {},
    /** Scopes Bitbucket said were needed, when a 403 is caused by the token itself. */
    readonly requiredScopes: string[] = [],
    readonly retryAfterSeconds?: number,
    /** Machine-readable reason some services send, such as "account-service.user.2fa-required". */
    readonly code?: string,
    /** The longer explanation that comes with a bare "Forbidden" or "Conflict". */
    readonly detail?: string,
  ) {
    super(message);
  }
}

function kindForStatus(status: number): ApiErrorKind {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404 || status === 410) return 'not-found';
  if (status === 409) return 'conflict';
  if (status === 429) return 'rate-limited';
  if (status >= 500) return 'server';
  return 'invalid';
}

const FALLBACK: Record<ApiErrorKind, string> = {
  network: "Can't reach Bitbucket. Check your connection and try again.",
  unauthorized: 'Your sign-in has expired. Sign in again to continue.',
  forbidden: "You don't have permission to do that.",
  'not-found': "This doesn't exist, or you don't have access to it.",
  conflict: 'Someone else changed this first. Refresh and try again.',
  'rate-limited': 'Bitbucket is limiting requests right now. Try again in a little while.',
  invalid: "Bitbucket didn't accept that request.",
  server: 'Bitbucket had a problem. Try again in a moment.',
};

/** 402 comes as plain text, for features the workspace's plan leaves out, such as snippets on Free. */
export const PLAN_MESSAGE = "This workspace's Bitbucket plan doesn't include this.";

/** Parses `{type:"error", error:{message, detail, fields}}`; tolerates HTML and empty bodies. */
export function errorFromResponse(status: number, body: string, retryAfter?: string | null): ApiError {
  const kind = kindForStatus(status);
  let message = status === 402 ? PLAN_MESSAGE : FALLBACK[kind];
  let fields: Record<string, string[]> = {};
  let requiredScopes: string[] = [];
  let code: string | undefined;
  let detail: string | undefined;
  try {
    const parsed = JSON.parse(body);
    // The deployments service sends `{key, message, arguments}` with no `error` wrapper.
    const error = parsed?.error ?? parsed;
    const key = error?.data?.key ?? error?.key;
    if (typeof key === 'string') code = key;
    if (typeof error?.detail === 'string') detail = error.detail;
    if (typeof error?.message === 'string' && error.message && kind !== 'unauthorized') message = error.message;
    if (error?.fields && typeof error.fields === 'object') {
      fields = Object.fromEntries(
        Object.entries(error.fields).map(([k, v]) => [k, Array.isArray(v) ? v.map(String) : [String(v)]]),
      );
      const first = Object.values(fields)[0]?.[0];
      if (first) message = first;
    }
    // Pipelines and deployments put validation reasons here, under a generic message.
    const reasons = error?.data?.arguments ?? error?.arguments;
    if (code?.endsWith('validation-error') && reasons) message = Object.values(reasons).join(' ');
    if (Array.isArray(error?.detail?.required)) requiredScopes = error.detail.required.map(String);
  } catch {
    // Not JSON: keep the fallback message.
  }
  const seconds = Number(retryAfter);
  return new ApiError(kind, message, status, fields, requiredScopes, retryAfter && Number.isFinite(seconds) ? seconds : undefined, code, detail);
}

const TIMEOUT = 'timeout';
export const networkError = () => new ApiError('network', FALLBACK.network);
/** Bitbucket went silent. What a write asked for may have happened all the same. */
export const timeoutError = (write: boolean) =>
  new ApiError(
    'network',
    write
      ? 'Bitbucket took too long to answer. This may have gone through anyway, so check before trying again.'
      : 'Bitbucket is taking too long to answer. Check your connection and try again.',
    0,
    {},
    [],
    undefined,
    TIMEOUT,
  );
export const isTimeout = (error: unknown) => error instanceof ApiError && error.code === TIMEOUT;
export const notFound = () => new ApiError('not-found', FALLBACK['not-found'], 404);
/** A success that isn't the JSON it should be. */
export const unreadableReply = () => new ApiError('server', FALLBACK.server);

export function errorMessage(error: unknown): string {
  return error instanceof Error && error.message ? error.message : 'Something went wrong.';
}
