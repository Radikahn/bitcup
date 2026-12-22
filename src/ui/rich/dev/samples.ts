import type { Account, Comment } from '@/api/models';

const person = (name: string, uuid: string): Account => ({ type: 'user', uuid, display_name: name, account_id: `712020:${uuid.slice(1, 5)}` });
export const me = person('Sam Rivera', '{sam0-1}');
const mei = person('Mei Tanaka', '{mei0-2}');

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000).toISOString();
let id = 1;
const comment = (user: Account | null, raw: string, extra: Partial<Comment> = {}): Comment => {
  const at = minutesAgo(200 - id);
  return { id: id++, user, content: { raw, markup: 'markdown' }, created_on: at, updated_on: at, ...extra };
};

export const SAMPLE_DIFF = `diff --git a/src/cart/cart.ts b/src/cart/cart.ts
index 1111111..2222222 100644
--- a/src/cart/cart.ts
+++ b/src/cart/cart.ts
@@ -1,4 +1,5 @@
 import type { Money } from '../lib/money';
+import { applyDiscounts, type Discount } from './discounts';
 
 export interface CartLine {
   sku: string;
@@ -26,7 +27,9 @@ export function cartReducer(lines: CartLine[], action: CartAction): CartLine[] {
   }
 }
 
-export function total(lines: CartLine[]): number {
-  return lines.reduce((sum, line) => sum + line.unitPrice.amount * line.quantity, 0);
+/* Sums the cart before
+   any discounts apply. */
+export function subtotal(lines: CartLine[]): number {
+  return lines.reduce((sum, line) => sum + line.unitPrice.amount * line.quantity, 0);
 }
 
diff --git a/docs/guide.md b/docs/setup guide.md
similarity index 90%
rename from docs/guide.md
rename to docs/setup guide.md
index 1..2 100644
--- a/docs/guide.md
+++ b/docs/setup guide.md\t
@@ -1,3 +1,3 @@
 # Setup
-Run \`npm install\`.
+Run \`bun install\`.
 Then start it.
diff --git a/logo.png b/logo.png
index 1..2 100644
Binary files a/logo.png and b/logo.png differ
diff --git a/scripts/deploy.sh b/scripts/deploy.sh
old mode 100644
new mode 100755
diff --git a/bun.lock b/bun.lock
index 1..2 100644
--- a/bun.lock
+++ b/bun.lock
@@ -1,2 +1,2 @@
-"a": 1
+"a": 2
 "b": 1
diff --git a/main.go b/main.go
new file mode 100644
index 0000000..3
--- /dev/null
+++ b/main.go
@@ -0,0 +1,5 @@
+package main
+
+func main() {
+\tserver.Run("0.0.0.0", 8080) // a deliberately long comment to show how lines that do not fit are handled
+}
\\ No newline at end of file
`;

const root = comment(me, 'Should this round before or after discounts?', { inline: { path: 'src/cart/cart.ts', to: 34 } });
export const SAMPLE_COMMENTS: Comment[] = [
  root,
  comment(mei, "After. See #12, and `roundHalfEven` in money.ts.\n\n```suggestion\n  return roundHalfEven(lines.reduce((sum, line) => sum + line.unitPrice.amount * line.quantity, 0));\n```", { parent: { id: root.id }, updated_on: minutesAgo(1) }),
  comment(me, '', { deleted: true, inline: { path: 'src/cart/cart.ts', from: 29 } }),
  comment(mei, 'Is this still used?', { parent: { id: 3 } }),
  comment(mei, 'Nice cleanup overall.', { inline: { path: 'src/cart/cart.ts' } }),
  comment(null, 'This constant looks unused.', {
    inline: { path: 'src/cart/cart.ts', to: 90, context_lines: '--- a/src/cart/cart.ts\n+++ b/src/cart/cart.ts\n@@ -88,3 +88,3 @@\n }\n \n-const MAX = 10;\n+const MAX = 99;\n' },
  }),
  comment(mei, 'Fixed in the last commit.', { inline: { path: 'docs/setup guide.md', to: 2 }, resolution: { user: me, created_on: minutesAgo(5) } }),
  comment(mei, 'Can we delete this file?', { inline: { path: 'src/old.ts', to: 4 } }),
];
export const SAMPLE_THREAD = [root, SAMPLE_COMMENTS[1], comment(me, 'Good call, done.', { parent: { id: root.id } })];

export const SAMPLE_MARKDOWN = `# Storefront

The **Northwind** _storefront_, see [the guide](docs/guide.md) or https://example.com. Ask @{712020:mei0} about \`total()\`, ~~not~~ #12, a50139bf251bd2a8986d45eecbaa917621672fd6 :tada:

![Build](https://img.shields.io/badge/build-passing-green.svg) [![License](https://img.shields.io/badge/license-MIT-blue.svg)](https://example.com)

- [x] Catalogue
- [ ] Gift cards
  - [ ] Nested **task**
1. First
2. Second
   > A quote with \`code\`

| Script | What it does | Time |
| --- | :-: | --: |
| \`dev\` | Starts the dev server and watches every file for changes | 1.2 s |
| \`test\` | Runs unit tests | 14 s |

\`\`\`ts
export function format({ amount, currency }: Money, locale = 'en-US'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount / 100); // minor units
}
\`\`\`

---

<p align="center"><b>Centred</b> <img src="missing.png" alt="A missing picture"></p>

[Not a link](javascript:alert(1)) and List<String>
`;

const STATEMENTS = [
  "import { useState } from 'react';", 'export function total(lines: CartLine[], rate = 1.21): number {', '  // Prices are integers in minor units until they are displayed.',
  '  const sum = lines.reduce((acc, line) => acc + line.unitPrice.amount * line.quantity, 0);', "  if (sum < 0) throw new Error(`Negative total: ${sum}`);", '  return Math.round(sum * rate);', '}', '',
];
const statement = (i: number) => STATEMENTS[i % STATEMENTS.length];

/** 40 files of 500 lines, a third of them changed. */
export function bigDiff(files = 40, lines = 500): string {
  const out: string[] = [];
  for (let f = 0; f < files; f++) {
    const body: string[] = [];
    let from = 0;
    let to = 0;
    for (let i = 0; i < lines; i++) {
      const kind = i % 9 === 3 ? '-' : i % 9 === 4 || i % 9 === 5 ? '+' : ' ';
      if (kind !== '+') from++;
      if (kind !== '-') to++;
      body.push(kind + (kind === '+' ? statement(i - 1).replace('sum', 'subtotal') : statement(i)));
    }
    out.push(`diff --git a/src/module-${f}/total.ts b/src/module-${f}/total.ts`, 'index 1..2 100644', `--- a/src/module-${f}/total.ts`, `+++ b/src/module-${f}/total.ts`, `@@ -1,${from} +1,${to} @@`, ...body);
  }
  return `${out.join('\n')}\n`;
}
/** One file changed in 20,000 places at once. */
export const longDiff = () => bigDiff(1, 20_000);

export function bigCode(bytes = 1_000_000): string {
  const out: string[] = [];
  for (let size = 0, i = 0; size < bytes; i++) {
    out.push(statement(i));
    size += statement(i).length + 1;
  }
  return out.join('\n');
}
export const minifiedCode = () => bigCode(1_000_000).replaceAll('\n', '');
