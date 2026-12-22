# Architecture

```
src/app/            Routes only: thin screens. (app)/ is everything behind sign-in, one flat stack.
src/features/<x>/   A feature's hooks, API calls, components and tests.
src/ui/             Design system. ui/rich/ is Markdown, code, diffs and the comment composer.
src/api/            Client, errors, shared models, query hooks.
src/auth/           Sessions, keychain storage, credentials.
src/mocks/          In-app Bitbucket: powers demo mode and tests.
src/lib/            links.ts (all cross-feature destinations), format.ts.
spec/               Bitbucket's OpenAPI spec, for reference and for spec-test.
```

## Requests

`BitbucketClient` (`src/api/client.ts`) is the only thing that talks to Bitbucket. It adds credentials,
replays once after a renewed 401, and throws `ApiError` for every failure. It refuses hosts other than
api.bitbucket.org, because `next` links are absolute and credentials must not leak.

- Build paths with the `path` tag so values are encoded: ``path`/repositories/${ws}/${repo}` ``.
- Filter with `q=`; quote user input with `quote()`.
- Page by following `next`. Never construct page URLs.
- Ask for less with `fields`, e.g. `fields=+values.reviewers` or `fields=values.name,next`.
- Server state lives in TanStack Query. Mutations invalidate the narrowest key that changed.

Query keys start with the resource, then its coordinates: `['pull-requests', ws, repo]`,
`['pull-request', ws, repo, id]`, `['pull-request', ws, repo, id, 'comments']`.
Each account has its own `QueryClient`, so keys never include the account.

## Branch names contain slashes

`/src/{commit}/{path}` and `/commits/{revision}` can't take `feature/x` in the path. Resolve the branch to
its commit hash first (`/refs/branches/{name}`, which does accept an encoded name) or use the documented
`include=` parameter. In app URLs, refs and paths travel as query params.

## Look

Every screen is one flat colour, and everything on it is glass. The user picks one accent; the whole palette follows from it.

- `palette.ts` builds the colours from the accent in OKLCH: fixed lightness, a little of the accent's hue. `readableOn()` moves a colour that would be hard to read. `palette-test.ts` checks the contrast of accents from all over the wheel, so change numbers there, not in screens.
- `accent.ts` keeps the choice on the device, for every account. Status and diff colours never follow it: red always means failed. Neither do the icon, splash and logo.
- `accent` is for text and icons, `accentFill` with `onAccent` for filled controls. In light mode a yellow accent differs a lot between the two.
- `<Glass>` is the material, already inside `Section`, `Button`, `TextField`, `ChipPicker`, `Tiles`, `ActionBar` and `Sheet`'s close button. Never give it or a parent an `opacity`: iOS stops drawing it. Where there is no Liquid Glass it is a flat `pane`.
- Long lists use the flat `pane` too (`PagedList` does it, `ListPane` elsewhere). Rows are recycled, and glass for each is slow to scroll.
- Code, diffs and logs sit on solid `surface`.

## The sample server

`src/mocks` is a small Bitbucket running inside the app. Demo mode uses it (App Review and curious users have
no account), and so do tests, so both exercise the same screens as real data. `MockGit` keeps real trees and
histories: commits, diffs, merge bases and merges are computed, not canned.

Each feature registers its routes in its own `src/mocks/<feature>.ts` and seeds its own state there. Routes use
the spec's templates; `spec-test` fails if one doesn't exist in the real API or is deprecated.

## Security

- Tokens live only in the keychain, this-device-only, one item per account. Never log them or put them in query keys, URLs or errors.
- OAuth refresh tokens work once. Only `credentialsFor` renews them: one renewal at a time per account, saved before use. Only a definite rejection ends a session.
- A 401 isn't proof that a session is over, because Bitbucket also sends it when an endpoint doesn't take that kind of token. `SessionProvider` checks `/user` before asking anyone to sign in again.
- Preferences saved per account use `expo-sqlite/kv-store` keys ending in `.<session id>`. Signing out deletes those.
- No analytics, no third-party SDKs, no server except the optional OAuth token broker (`workers/oauth-broker`), which exists because Bitbucket's OAuth needs a client secret and has no PKCE.
- Source code is sensitive: nothing fetched is written to disk unless the user exports it, except profile pictures, which signing out clears. Show images from repositories with `cachePolicy="memory"`. `modules/memory-only-network` turns off iOS's own network cache, which would otherwise save every reply and the headers of its request.
