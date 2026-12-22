#!/usr/bin/env bun
/**
 * Calls the real Bitbucket API as the test account, for checking how it actually behaves.
 *   bun scripts/live.ts GET '/repositories/{ws}'
 *   bun scripts/live.ts POST '/repositories/{ws}/my-repo' '{"scm":"git"}'
 *   bun scripts/live.ts GET '/repositories/{ws}/x/src/main/README.md' --raw
 *   bun scripts/live.ts POST '/repositories/{ws}/x/src' -F 'message=Add' -F 'a b.txt=hello' -F 'logo.png=@/tmp/logo.png'
 *   bun scripts/live.ts POST '/repositories/{ws}/x/src' --urlencoded -F 'message=Add' -F 'a.txt=hello'
 *   bun scripts/live.ts POST '/repositories/{ws}/x/src' --body /tmp/form.txt 'multipart/form-data; boundary=x'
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
const urlencoded = rest.includes('--urlencoded');
const fields: [string, string][] = [];
let json: string | undefined;
let file: { path: string; type: string } | undefined;
const headers: Record<string, string> = {};
for (let i = 0; i < rest.length; i++) {
  const arg = rest[i];
  if (arg === '--raw' || arg === '--urlencoded') continue;
  if (arg === '--body') file = { path: rest[++i] ?? '', type: rest[++i] ?? '' };
  else if (arg === '-H') {
    const [name, ...value] = (rest[++i] ?? '').split(':');
    headers[name] = value.join(':').trim();
  } else if (arg !== '-F') json = arg;
  else {
    const field = rest[++i] ?? '';
    const equals = field.indexOf('=');
    fields.push([field.slice(0, equals), field.slice(equals + 1)]);
  }
}
let body: string | ArrayBuffer | URLSearchParams | FormData | undefined = json;
if (file) body = await Bun.file(file.path).arrayBuffer();
else if (fields.length && urlencoded) body = new URLSearchParams(fields);
else if (fields.length) {
  body = new FormData();
  for (const [name, value] of fields) {
    if (value.startsWith('@')) body.append(name, Bun.file(value.slice(1)), value.slice(1).split('/').pop());
    else body.append(name, value);
  }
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
    ...(json ? { 'Content-Type': 'application/json' } : {}),
    ...(file ? { 'Content-Type': file.type } : {}),
    ...headers,
  },
  body,
});
const text = await response.text();
console.error(`${response.status} ${response.headers.get('content-type') ?? ''} ${response.headers.get('location') ?? ''}`);
if (response.redirected) console.error(`redirected to ${response.url}`);
try {
  console.log(raw ? text : JSON.stringify(JSON.parse(text), null, 2));
} catch {
  console.log(text);
}
process.exit(response.ok ? 0 : 1);
