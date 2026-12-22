import { daysAgo, hoursAgo, minutesAgo } from './clock';
import type { MockDb } from './db';

/**
 * The demo company's repositories. This is what App Review and "Try the demo" users see,
 * so keep it realistic. Pull requests, pipelines and so on are seeded by their own modules
 * and refer to the branches created here.
 */
export function seedRepositories(db: MockDb) {
  const store = db.addProject('northwind', 'STORE', 'Storefront', 'Everything customers see.');
  const platform = db.addProject('northwind', 'PLAT', 'Platform', 'Shared services and infrastructure.');
  const personal = db.addProject('sam-rivera', 'SIDE', 'Side projects');
  personal.is_private = false; // dotfiles is public, which private projects don't allow

  const web = db.addRepo('northwind', 'storefront-web', {
    project: store,
    language: 'typescript',
    description: 'Customer-facing store: catalogue, cart and checkout.',
    updated_on: minutesAgo(35),
    mainbranch: { type: 'branch', name: 'main' },
  });
  const w = web.git;
  w.commit('main', WEB_FILES, { message: 'Initial storefront scaffold', author: 'priya', date: daysAgo(60) });
  w.commit('main', { 'src/lib/money.ts': MONEY_V1, 'src/lib/money.test.ts': MONEY_TEST }, {
    message: 'Add money formatting helpers\n\nAll prices are integers in minor units until they are displayed.',
    author: 'sam',
    date: daysAgo(41),
  });
  w.commit('main', { 'src/cart/cart.ts': CART_V1 }, { message: 'Add cart reducer', author: 'jonas', date: daysAgo(30) });
  w.tags.set('v1.0.0', { hash: w.branches.get('main')!, message: 'First public release', date: daysAgo(29) });
  w.createBranch('feature/cart-discounts', 'main');
  w.commit('feature/cart-discounts', { 'src/cart/discounts.ts': DISCOUNTS_V1 }, {
    message: 'Add percentage and fixed discounts',
    author: 'priya',
    date: hoursAgo(30),
  });
  w.commit('feature/cart-discounts', { 'src/cart/cart.ts': CART_V2, 'src/cart/discounts.ts': DISCOUNTS_V2, 'src/cart/discounts.test.ts': DISCOUNTS_TEST }, {
    message: 'Apply discounts when totalling the cart',
    author: 'priya',
    date: hoursAgo(5),
  });
  w.createBranch('fix/currency-rounding', 'main');
  w.commit('fix/currency-rounding', { 'src/lib/money.ts': MONEY_V2 }, {
    message: 'Round half to even when converting currencies',
    author: 'sam',
    date: hoursAgo(9),
  });
  w.commit('main', { 'README.md': WEB_README_V2 }, { message: 'Document local setup', author: 'mei', date: daysAgo(2) });
  w.tags.set('v1.1.0', { hash: w.branches.get('main')!, message: 'Cart improvements', date: daysAgo(2) });

  const api = db.addRepo('northwind', 'payments-api', {
    project: platform,
    language: 'go',
    description: 'Charges, refunds and payouts.',
    updated_on: hoursAgo(4),
    mainbranch: { type: 'branch', name: 'main' },
  });
  api.git.commit('main', API_FILES, { message: 'Payments service skeleton', author: 'jonas', date: daysAgo(90) });
  api.git.commit('main', { 'internal/refund/refund.go': REFUND_GO }, { message: 'Support partial refunds', author: 'mei', date: daysAgo(12) });
  api.git.createBranch('feature/idempotency-keys', 'main');
  api.git.commit('feature/idempotency-keys', { 'internal/charge/charge.go': CHARGE_V2 }, {
    message: 'Require idempotency keys on charges',
    author: 'jonas',
    date: hoursAgo(4),
  });

  const infra = db.addRepo('northwind', 'infrastructure', {
    project: platform,
    language: 'terraform',
    description: 'Terraform for every environment.',
    updated_on: daysAgo(3),
    mainbranch: { type: 'branch', name: 'main' },
  });
  infra.git.commit('main', { 'README.md': '# Infrastructure\n\nOne directory per environment.\n', 'production/main.tf': MAIN_TF }, {
    message: 'Describe production network',
    author: 'mei',
    date: daysAgo(3),
  });

  const dotfiles = db.addRepo('sam-rivera', 'dotfiles', {
    project: personal,
    language: 'shell',
    description: 'zsh, git and editor settings.',
    is_private: false,
    fork_policy: 'allow_forks',
    updated_on: daysAgo(15),
    mainbranch: { type: 'branch', name: 'main' },
  });
  dotfiles.git.commit('main', { 'README.md': '# dotfiles\n\n`./install.sh` links everything into place.\n', 'install.sh': INSTALL_SH }, {
    message: 'Start fresh',
    author: 'sam',
    date: daysAgo(15),
  });
}

const MONEY_V1 = `export type Currency = 'USD' | 'EUR' | 'GBP';

/** An amount in minor units: 1050 is $10.50. */
export interface Money {
  amount: number;
  currency: Currency;
}

export function format({ amount, currency }: Money, locale = 'en-US'): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount / 100);
}

export function convert(money: Money, rate: number, currency: Currency): Money {
  return { amount: Math.round(money.amount * rate), currency };
}
`;
const MONEY_V2 = MONEY_V1.replace(
  '  return { amount: Math.round(money.amount * rate), currency };\n',
  '  return { amount: roundHalfEven(money.amount * rate), currency };\n',
) + `
/** Banker's rounding: avoids drifting upwards when many amounts are converted. */
function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  if (value - floor !== 0.5) return Math.round(value);
  return floor % 2 === 0 ? floor : floor + 1;
}
`;
const MONEY_TEST = `import { format } from './money';

test('formats minor units', () => {
  expect(format({ amount: 1050, currency: 'USD' })).toBe('$10.50');
});
`;
const CART_V1 = `import type { Money } from '../lib/money';

export interface CartLine {
  sku: string;
  quantity: number;
  unitPrice: Money;
}

export type CartAction =
  | { type: 'add'; line: CartLine }
  | { type: 'remove'; sku: string }
  | { type: 'clear' };

export function cartReducer(lines: CartLine[], action: CartAction): CartLine[] {
  switch (action.type) {
    case 'add':
      return [...lines, action.line];
    case 'remove':
      return lines.filter((line) => line.sku !== action.sku);
    case 'clear':
      return [];
  }
}

export function total(lines: CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.unitPrice.amount * line.quantity, 0);
}
`;
const CART_V2 = CART_V1.replace(
  "import type { Money } from '../lib/money';\n",
  "import type { Money } from '../lib/money';\nimport { applyDiscounts, type Discount } from './discounts';\n",
).replace(
  `export function total(lines: CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.unitPrice.amount * line.quantity, 0);
}`,
  `export function subtotal(lines: CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.unitPrice.amount * line.quantity, 0);
}

export function total(lines: CartLine[], discounts: Discount[] = []): number {
  return applyDiscounts(subtotal(lines), discounts);
}`,
);
const DISCOUNTS_V1 = `export type Discount =
  | { kind: 'percent'; value: number }
  | { kind: 'fixed'; amount: number };

/** Fixed discounts apply first, then percentages. */
export function applyDiscounts(amount: number, discounts: Discount[]): number {
  let result = amount;
  for (const d of discounts) if (d.kind === 'fixed') result -= d.amount;
  for (const d of discounts) if (d.kind === 'percent') result *= 1 - d.value / 100;
  return Math.max(0, Math.round(result));
}
`;
const DISCOUNTS_V2 = DISCOUNTS_V1.replace('then percentages.', 'then percentages. Never goes below zero.');
const DISCOUNTS_TEST = `import { applyDiscounts } from './discounts';

test('fixed discounts apply before percentages', () => {
  const result = applyDiscounts(10_000, [
    { kind: 'percent', value: 10 },
    { kind: 'fixed', amount: 1_000 },
  ]);
  expect(result).toBe(8_100);
});
`;
const WEB_README = `# storefront-web

The Northwind storefront.

## Features

- Product catalogue with search
- Cart and checkout
- Works offline once loaded
`;
const WEB_README_V2 = `${WEB_README}
## Local setup

\`\`\`sh
bun install
bun run dev
\`\`\`

| Script | What it does |
| --- | --- |
| \`dev\` | Starts the dev server |
| \`test\` | Runs unit tests |
| \`build\` | Creates a production build |

> Need access to the staging API? Ask in **#storefront**.

- [x] Catalogue
- [x] Cart
- [ ] Gift cards
`;
const WEB_FILES = {
  'README.md': WEB_README,
  'package.json': `{
  "name": "storefront-web",
  "private": true,
  "scripts": {
    "dev": "vite",
    "test": "vitest",
    "build": "vite build"
  }
}
`,
  'bitbucket-pipelines.yml': `image: oven/bun:1

pipelines:
  default:
    - step:
        name: Test
        caches: [bun]
        script:
          - bun install --frozen-lockfile
          - bun run test
  branches:
    main:
      - step:
          name: Build
          script:
            - bun run build
      - step:
          name: Deploy to production
          deployment: production
          trigger: manual
          script:
            - ./scripts/deploy.sh
  pull-requests:
    "**":
      - step:
          name: Check pull request
          script:
            - bun run lint
            - bun run test
  custom:
    deploy:
      - variables:
          - name: ENVIRONMENT
            default: staging
            allowed-values: [test, staging]
          - name: RELEASE_NOTE
          - name: DEPLOY_TOKEN
      - step:
          name: Deploy
          script:
            - ./scripts/deploy.sh "$ENVIRONMENT"
    nightly-audit:
      - step:
          name: Audit dependencies
          script:
            - bun audit
`,
  'src/main.tsx': `import { createRoot } from 'react-dom/client';

import { App } from './app';

createRoot(document.getElementById('root')!).render(<App />);
`,
  'src/app.tsx': `import { useReducer } from 'react';

import { cartReducer, total } from './cart/cart';

export function App() {
  const [lines, dispatch] = useReducer(cartReducer, []);
  return (
    <main>
      <h1>Northwind</h1>
      <p>{lines.length} items, total {total(lines)}</p>
      <button onClick={() => dispatch({ type: 'clear' })}>Empty cart</button>
    </main>
  );
}
`,
  'scripts/deploy.sh': '#!/usr/bin/env bash\nset -euo pipefail\naws s3 sync dist "s3://$BUCKET"\n',
};
const CHARGE_V1 = `package charge

import "context"

type Request struct {
	Amount   int64
	Currency string
}

func (s *Service) Create(ctx context.Context, req Request) (*Charge, error) {
	if req.Amount <= 0 {
		return nil, ErrInvalidAmount
	}
	return s.gateway.Charge(ctx, req)
}
`;
const CHARGE_V2 = CHARGE_V1.replace('type Request struct {\n', 'type Request struct {\n\tIdempotencyKey string\n').replace(
  '\treturn s.gateway.Charge(ctx, req)\n',
  `	if req.IdempotencyKey == "" {
		return nil, ErrMissingIdempotencyKey
	}
	if existing, err := s.store.FindByKey(ctx, req.IdempotencyKey); err == nil {
		return existing, nil
	}
	return s.gateway.Charge(ctx, req)
`,
);
const REFUND_GO = `package refund

// Partial returns how much of a charge can still be refunded.
func Partial(charged, refunded int64) int64 {
	if refunded >= charged {
		return 0
	}
	return charged - refunded
}
`;
const API_FILES = {
  'README.md': '# payments-api\n\nCharges, refunds and payouts for Northwind.\n\n```sh\ngo run ./cmd/server\n```\n',
  'go.mod': 'module northwind.example/payments\n\ngo 1.26\n',
  'bitbucket-pipelines.yml': `image: golang:1.26

pipelines:
  default:
    - step:
        name: Test
        script:
          - go test ./...
`,
  'cmd/server/main.go': 'package main\n\nfunc main() {\n\tserver.Run()\n}\n',
  'internal/charge/charge.go': CHARGE_V1,
};
const MAIN_TF = `resource "aws_vpc" "main" {
  cidr_block = "10.0.0.0/16"
  tags = {
    Name = "production"
  }
}
`;
const INSTALL_SH = '#!/usr/bin/env zsh\nfor f in zshrc gitconfig vimrc; do\n  ln -sf "$PWD/$f" "$HOME/.$f"\ndone\n';
