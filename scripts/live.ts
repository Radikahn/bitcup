#!/usr/bin/env bun
/**
 * Calls the real Bitbucket API as the test account, for checking how it actually behaves.
 *   bun scripts/live.ts GET '/repositories/{ws}'
 *   bun scripts/live.ts POST '/repositories/{ws}/my-repo' '{"scm":"git"}'
 *   bun scripts/live.ts GET '/repositories/{ws}/x/src/main/README.md' --raw
 *
 * Credentials come from the macOS keychain (service "bitcup-live-test"; accounts: token, email,
 * workspace) and are never printed. Only the test workspace can be reached: `{ws}` expands to it
 * and any other workspace is refused.
 */
import { $ } from 'bun';

const secret = async (account: string) =>
  (await $`security find-generic-password -s bitcup-live-test -a ${account} -w`.quiet().text()).trim();

const [method = 'GET', template = '', ...rest] = process.argv.slice(2);
const raw = rest.includes('--raw');
const body = rest.find((a) => a !== '--raw');

const workspace = await secret('workspace');
const path = template.replaceAll('{ws}', workspace).replace('https://api.bitbucket.org/2.0', '');
const pathname = new URL(`https://api.bitbucket.org/2.0${path}`).pathname.replace('/2.0', '');
const own = [`/repositories/${workspace}`, `/workspaces/${workspace}`, `/snippets/${workspace}`];
const allowed = own.some((p) => pathname === p || pathname.startsWith(`${p}/`)) || /^\/(user|hook_events)(\/|$)/.test(pathname) || /^\/users\//.test(pathname);
if (!path.startsWith('/') || !allowed) {
  console.error(`Refused: ${pathname} is outside the test workspace.`);
  process.exit(2);
}

const response = await fetch(`https://api.bitbucket.org/2.0${path}`, {
  method,
  headers: {
    Authorization: `Basic ${btoa(`${await secret('email')}:${await secret('token')}`)}`,
    ...(body ? { 'Content-Type': 'application/json' } : {}),
  },
  body,
});
const text = await response.text();
console.error(`${response.status} ${response.headers.get('content-type') ?? ''} ${response.headers.get('location') ?? ''}`);
try {
  console.log(raw ? text : JSON.stringify(JSON.parse(text), null, 2));
} catch {
  console.log(text);
}
process.exit(response.ok ? 0 : 1);
