#!/usr/bin/env bun
/**
 * Regenerates the open-source licences shown in Settings › About. Run it after changing dependencies:
 *   bun scripts/licences.ts
 *
 * Covers everything reachable from package.json's `dependencies`, minus the build tools that Expo and
 * React Native list there but that never reach the app, plus the native libraries bundled inside them.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..');
const OUTPUT = join(ROOT, 'src/features/accounts/licences.json');

const BUILD_ONLY = [
  /^@babel\//, /^babel-/, /^@types\//, /^jest/, /^@jest\//, /^istanbul/, /^@istanbuljs\//, /^eslint/,
  /^metro/, /^hermes-/, /^flow-(parser|estree)$/, /^expo-dev-/, /^expo-modules-(cli|autolinking|macros)$/, /^react-devtools/,
  /^@expo\/(cli|code-signing|config|devcert|devtools|env|fingerprint|image-utils|json-file|local-build|log-box|metro|osascript|package|plist|prebuild|require-utils|router-server|schema|spawn|sudo|xcpretty)/,
  /^@react-native\/(babel|codegen|community|debugger|dev-middleware|gradle|js-polyfills|metro)/,
  /^(chromium-edge-launcher|glob|semver|tinyglobby|ws|xml2js|yargs)$/,
];

/** Compiled into the native side of a dependency, which doesn't ship their licences. */
const NATIVE: { name: string; license: string; repo: string; file: string }[] = [
  { name: 'SDWebImage', license: 'MIT', repo: 'SDWebImage/SDWebImage', file: 'LICENSE' },
  { name: 'SDWebImageAVIFCoder', license: 'MIT', repo: 'SDWebImage/SDWebImageAVIFCoder', file: 'LICENSE' },
  { name: 'SDWebImageSVGCoder', license: 'MIT', repo: 'SDWebImage/SDWebImageSVGCoder', file: 'LICENSE' },
  { name: 'SDWebImageWebPCoder', license: 'MIT', repo: 'SDWebImage/SDWebImageWebPCoder', file: 'LICENSE' },
  { name: 'libwebp', license: 'BSD-3-Clause', repo: 'webmproject/libwebp', file: 'COPYING' },
  { name: 'libavif', license: 'BSD-2-Clause', repo: 'AOMediaCodec/libavif', file: 'LICENSE' },
  { name: 'dav1d', license: 'BSD-2-Clause', repo: 'videolan/dav1d', file: 'COPYING' },
  { name: 'Boost', license: 'BSL-1.0', repo: 'boostorg/boost', file: 'LICENSE_1_0.txt' },
  { name: 'double-conversion', license: 'BSD-3-Clause', repo: 'google/double-conversion', file: 'LICENSE' },
  { name: 'fast_float', license: 'MIT', repo: 'fastfloat/fast_float', file: 'LICENSE-MIT' },
  { name: 'fmt', license: 'MIT', repo: 'fmtlib/fmt', file: 'LICENSE' },
  { name: 'Folly', license: 'Apache-2.0', repo: 'facebook/folly', file: 'LICENSE' },
  { name: 'glog', license: 'BSD-3-Clause', repo: 'google/glog', file: 'LICENSE.md' },
  { name: 'Hermes', license: 'MIT', repo: 'facebook/hermes', file: 'LICENSE' },
  { name: 'SocketRocket', license: 'BSD-3-Clause', repo: 'facebookincubator/SocketRocket', file: 'LICENSE' },
];

interface Manifest {
  version: string;
  license?: string;
  repository?: string | { url?: string };
  homepage?: string;
  bugs?: string | { url?: string };
  dependencies?: Record<string, string>;
}
const folder = (name: string) => join(ROOT, 'node_modules', name);
const manifest = (name: string): Manifest => JSON.parse(readFileSync(join(folder(name), 'package.json'), 'utf8'));
const licenceFile = (name: string) => {
  const file = readdirSync(folder(name)).find((f) => /^(licen[cs]e|copying)(\.|-|$)/i.test(f));
  return file && readFileSync(join(folder(name), file), 'utf8').trim();
};
async function download(repo: string, file: string): Promise<string | undefined> {
  const response = await fetch(`https://raw.githubusercontent.com/${repo}/HEAD/${file}`);
  return response.ok ? (await response.text()).trim() : undefined;
}
/** Packages published from a monorepo often leave the licence at its root. */
async function repositoryLicence({ repository, homepage, bugs }: Manifest): Promise<string | undefined> {
  const repo = /github\.com[/:]([\w.-]+\/[\w.-]+?)(\.git|[/#"]|$)/.exec(JSON.stringify([repository, homepage, bugs]))?.[1];
  return repo && ((await download(repo, 'LICENSE')) ?? (await download(repo, 'LICENSE.md')));
}

const names = new Set<string>();
const visit = (name: string) => {
  if (names.has(name) || BUILD_ONLY.some((pattern) => pattern.test(name)) || !existsSync(folder(name))) return;
  names.add(name);
  Object.keys(manifest(name).dependencies ?? {}).forEach(visit);
};
Object.keys(manifest('..').dependencies ?? {}).forEach(visit);

const texts: string[] = [];
const packages: { name: string; version?: string; license: string; text?: number }[] = [];
const add = (name: string, license: string, text: string | undefined, version?: string) => {
  let index = text ? texts.indexOf(text) : undefined;
  if (text && index === -1) index = texts.push(text) - 1;
  packages.push({ name, version, license, text: index });
};

for (const name of names) {
  const info = manifest(name);
  const text = licenceFile(name) ?? (await repositoryLicence(info));
  if (!text) console.warn(`No licence text: ${name} (${info.license})`);
  add(name, info.license ?? 'See licence', text, info.version);
}
for (const { name, license, repo, file } of NATIVE) {
  const text = await download(repo, file);
  if (!text) throw new Error(`No licence found for ${name}`);
  add(name, license, text);
}

packages.sort((a, b) => a.name.replace('@', '').localeCompare(b.name.replace('@', ''), 'en', { sensitivity: 'base' }));
await Bun.write(OUTPUT, `${JSON.stringify({ texts, packages }, null, 1)}\n`);
console.log(`${packages.length} packages, ${texts.length} licence texts`);
