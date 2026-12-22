# BitCup

A Bitbucket Cloud client for iOS (Android-compatible code, iOS is what we test). Expo SDK 58,
React Native 0.88, Expo Router, TypeScript strict. Read `docs/ARCHITECTURE.md` before your first change.

## Rules

- **bun only.** `bun`, `bunx`; never npm, npx, yarn or pnpm. Add packages with `bunx expo install <pkg>`.
- **No new native modules** without asking the orchestrator: everyone shares one dev-client build. Pure JS packages are fine when they earn their place.
- **Commits and PRs carry no attribution**: no `Co-Authored-By` trailers, no mention of AI tools. Imperative subject under 70 characters.
- **Never commit secrets**, or the test account's email, workspace or data. This repository is public.
- **Expo and React Native APIs have changed.** Don't write them from memory: fetch `https://docs.expo.dev/versions/v58.0.0/sdk/<module>.md` or `https://docs.expo.dev/llms.txt` first.
- **Bitbucket's API has changed too.** Look endpoints up with `bun scripts/spec.ts` (don't read the spec file whole), then real behaviour with `bun scripts/live.ts` (see below). The issue tracker, app passwords, `/repositories` without a workspace, and `/search/code` no longer exist.
- Run `bun run check` (types, lint, tests) before saying anything is done.
- Stay in the files your feature owns. If you need a change to shared code (`src/api`, `src/ui`, `src/lib`, `src/mocks` core, `src/app/_layout.tsx`), keep it small and additive, and call it out in your final report.

## Commands

```sh
bun run check                       # typecheck + lint + tests
bun run test src/features/x         # one area
bunx expo start --dev-client --port 8082   # Metro; use a free port, others are running
bun scripts/spec.ts --tag Pipelines  # or a path fragment, or --schema pipeline_step
bun scripts/live.ts GET '/repositories/{ws}'   # real API, locked to the test workspace
bun scripts/licences.ts             # after changing dependencies; a test checks the list
./scripts/build-dev-client.sh       # only when native dependencies or app.json change
```

### Running on a simulator

The dev client is already built at `/Users/radikahn/projects/personal/bbApp/build/dev-client/BitCup.app`
(bundle ID `com.radikahn.bitcup`). Don't rebuild it. Open **your assigned simulator** with the
`device_open` tool, install that app with the `agent-device` command it returns, start Metro on your own
port, then `agent-device open com.radikahn.bitcup --relaunch --metro-port <port>`. Tap "Try the demo" to
sign in to sample data. Deep links: `bitcup://repo/northwind/storefront-web`.
`agent-device` thinks tab bar buttons are covered; press them by coordinates. Close your simulator and stop
Metro when you finish.

### Live API

`scripts/live.ts` reads credentials from the keychain and refuses any workspace but the test one. Create
your own repos named `<feature>-…` in project `PROBE` (creating a repo without a project fails), and delete
them when done. Never touch another feature's repos. When the real API disagrees with the spec, trust
the API, make the sample server match, and record it under "API findings" in your report.

## Conventions

- Colours come from `useColors()`, never raw hex: the user picks the accent. Read "Look" in the architecture notes before styling anything.
- UI comes from `@/ui`; the selected workspace from `useCurrentWorkspace()`; cross-feature navigation from `@/lib/links`; requests from `@/api/hooks` and `useClient()`.
- Every list uses `usePagedQuery` + `PagedList`. Every load has loading, empty and error states with retry.
- Every destructive or irreversible action goes through `confirm()`; every failed action through `showError()`.
- Every control has an accessibility label, 44pt touch target, and works with Dynamic Type, dark mode and VoiceOver.
- Copy is short, plain and in sentence case. Call the product "BitCup"; "Bitbucket" only names Atlassian's service.
- `Link asChild` drops a Pressable's `style` function; style an inner View instead, or just use `Row`.
- The React Compiler is on: don't add `useMemo`/`useCallback` by habit.
- Comments explain why, not what. No dead code, no TODOs without an owner.
- Tests go beside the code in `__tests__/*-test.ts(x)`. Test behaviour against the sample server, not implementation details.
