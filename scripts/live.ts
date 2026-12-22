#!/usr/bin/env bun
/**
 * Calls the real Bitbucket API as the test account, for checking how it actually behaves.
 *   bun scripts/live.ts GET '/repositories/{ws}'
 *   bun scripts/live.ts POST '/repositories/{ws}/my-repo' '{"scm":"git"}'
 *   bun scripts/live.ts GET '/repositories/{ws}/x/src/main/README.md' --raw
 *   bun scripts/live.ts POST '/snippets/{ws}' -F title=Notes -F file=@notes.md   (multipart, as curl)
 *   bun scripts/live.ts PUT '/snippets/{ws}/id' "$(cat body.txt)" -H 'Content-Type: multipart/form-data; boundary=x'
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
let form: FormData | undefined;
let body: string | undefined;
const headers: Record<string, string> = {};
for (let i = 0; i < rest.length; i++) {
  if (rest[i] === '-F') {
    const [name, ...value] = rest[++i].split('=');
    const text = value.join('=');
    form ??= new FormData();
    if (text.startsWith('@')) form.append(name, Bun.file(text.slice(1)), text.split('/').pop()!.replace(/^@/, ''));
    else form.append(name, text);
  } else if (rest[i] === '-H') {
    const [name, ...value] = rest[++i].split(':');
    headers[name] = value.join(':').trim();
  } else if (rest[i] !== '--raw') body = rest[i];
}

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
    ...headers,
  },
  body: form ?? body,
});
const text = await response.text();
console.error(`${response.status} ${response.headers.get('content-type') ?? ''} ${response.headers.get('location') ?? ''}`);
try {
  console.log(raw ? text : JSON.stringify(JSON.parse(text), null, 2));
} catch {
  console.log(text);
}
process.exit(response.ok ? 0 : 1);
