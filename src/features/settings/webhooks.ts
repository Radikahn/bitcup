import type { Webhook } from './types';

export const isHttps = (url: string) => /^https:\/\//i.test(url.trim());
export const isWebUrl = (url: string) => /^https?:\/\/[^\s/]+/i.test(url.trim());

export interface WebhookDraft {
  description: string;
  url: string;
  active: boolean;
  events: string[];
  /** New secret to set; empty leaves the current one alone. */
  secret: string;
  removeSecret: boolean;
}

export const draftFrom = (hook?: Webhook): WebhookDraft => ({
  description: hook?.description ?? '',
  url: hook?.url ?? '',
  active: hook?.active ?? true,
  events: hook?.events ?? [],
  secret: '',
  removeSecret: false,
});

export function webhookPayload({ description, url, active, events, secret, removeSecret }: WebhookDraft) {
  return {
    description: description.trim(),
    url: url.trim(),
    // Bitbucket treats a missing `active` as false.
    active,
    events,
    ...(removeSecret ? { secret: null } : secret ? { secret } : {}),
  };
}
