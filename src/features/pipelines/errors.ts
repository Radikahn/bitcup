import { ApiError } from '@/api/errors';
import type { PagedResult } from '@/api/hooks';

/** Bitbucket's own wording for these is just the status name. */
const BARE = /^(bad request|forbidden|conflict|not found|unprocessable entity)$/i;

export const TWO_STEP_MESSAGE =
  'Bitbucket needs two-step verification on your account before Pipelines can be turned on. Set it up on bitbucket.org, then try again.';
export const OUT_OF_MINUTES_MESSAGE =
  'This workspace has used up its build minutes for the month. Runs start again when the minutes reset, or after a plan upgrade on bitbucket.org. Self-hosted runners still work.';
export const NOT_ENABLED_MESSAGE = 'Pipelines is not enabled for this repository. Turn it on in pipeline settings.';

export function isOutOfMinutes(text: string | null | undefined): boolean {
  return !!text && /(build )?minutes?[^.]*(exceed|exhaust|used up|limit|run out)|(exceed|exhaust|out of|run out of)[^.]*minutes/i.test(text);
}

/** Rewrites an error from a Pipelines call so that it says what to do about it. */
export function explain(error: unknown): unknown {
  if (!(error instanceof ApiError)) return error;
  const say = (message: string) =>
    new ApiError(error.kind, message, error.status, error.fields, error.requiredScopes, error.retryAfterSeconds, error.code, error.detail);

  if (error.code === 'account-service.user.2fa-required') return say(TWO_STEP_MESSAGE);
  if (isOutOfMinutes(`${error.message} ${error.detail ?? ''}`)) return say(OUT_OF_MINUTES_MESSAGE);
  if (/quartz cron/i.test(error.detail ?? '')) return say("Bitbucket didn't accept that schedule. Check the cron expression.");
  if (BARE.test(error.message)) {
    // Some details are raw service dumps; only show the ones written for people, without their ids.
    if (error.detail && !error.detail.startsWith('Response Summary')) return say(error.detail.replace(/ for \w+ \{[\da-f-]{36}\}/, ''));
    if (error.kind === 'forbidden') return say("You don't have permission to do that.");
  }
  return error;
}

/** Variables, runners and SSH keys can only be read by admins, and Bitbucket just says "Forbidden". */
export function explainLoad(error: ApiError | null, place: 'repository' | 'workspace'): ApiError | null {
  if (error?.status !== 403 || error.requiredScopes.length) return error;
  return new ApiError('forbidden', `You need admin access to this ${place} to see this. Ask one of its admins.`, 403);
}
export const explainList = <T>(result: PagedResult<T>, place: 'repository' | 'workspace') =>
  ({ ...result, error: explainLoad(result.error, place) }) as PagedResult<T>;

/**
 * Starting a run on a repository where Pipelines was never enabled answers 404
 * "repository not found", although the repository is right there.
 */
export function explainRun(error: unknown): unknown {
  if (error instanceof ApiError && error.code === 'account-service.repository.not-found') {
    return new ApiError('not-found', NOT_ENABLED_MESSAGE, error.status);
  }
  return explain(error);
}

/** The request may have arrived even though the answer didn't, so "try again" could start a second run. */
export const mayHaveStarted = (error: unknown) =>
  error instanceof ApiError && (error.kind === 'network' || error.kind === 'server') && !isOutOfMinutes(`${error.message} ${error.detail ?? ''}`);
export const MAY_HAVE_STARTED_MESSAGE =
  "Bitbucket didn't answer, so the pipeline may have started anyway. Look for it in the list of runs before you try again.";

/** From 29 January 2027 changing environments needs repository admin rights. */
export function explainEnvironmentChange(error: unknown): unknown {
  if (error instanceof ApiError && (error.status === 403 || error.status === 410)) {
    return new ApiError(
      error.kind,
      'Changing environments needs admin access to this repository. You need the repository admin role, and a token with the repository:admin or admin:pipeline scope.',
      error.status,
      {},
      error.requiredScopes,
    );
  }
  return explain(error);
}
