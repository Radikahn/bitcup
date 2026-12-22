# OAuth broker

A small Cloudflare Worker that lets BitCup offer "Sign in with Bitbucket".

Bitbucket's OAuth needs a client secret to exchange codes and refresh tokens, and has no PKCE. A secret
inside an app isn't secret, so this Worker holds it. It stores nothing, logs nothing, and has no
dependencies. Without it, the app simply doesn't show the OAuth button; API tokens still work.

| Endpoint | Called by | Does |
| --- | --- | --- |
| `GET /authorize` | the app's sign-in sheet | Redirects to Bitbucket with a signed `state` that carries the app's PKCE challenge and expires in 10 minutes |
| `GET /callback` | Bitbucket | Redirects to `bitcup://oauth` with an encrypted, two-minute grant |
| `POST /token` | the app | Swaps the grant and the PKCE verifier for tokens |
| `POST /refresh` | the app | Swaps a refresh token for new tokens. Bitbucket rotates the refresh token every time |

Errors are `{"error": "…"}`. Only `400 invalid_grant` means the sign-in is over; the app treats everything
else as temporary.

## Set it up

Commands run in this folder. You need [bun](https://bun.sh) and a Cloudflare account; nothing needs installing.

### 1. Choose the address

The Worker's address is `https://bitcup-oauth-broker.<your-subdomain>.workers.dev`, unless you add a custom
domain. You need it for the next step. Your subdomain is in the Cloudflare dashboard under **Workers & Pages**.

### 2. Register the OAuth consumer

In Bitbucket, open **Workspace settings › Apps and features › OAuth consumers › Add consumer**. People signing
in see its name and description, and they don't need to belong to that workspace.

- **Callback URL:** `https://<address>/callback`, exactly. The broker doesn't send a `redirect_uri`, so
  Bitbucket always uses this one.
- **This is a private consumer:** tick it if it's shown. The secret stays on the server.
- **Permissions:** what the app's features use. Bitbucket grants all of them or none, so remove any you would
  rather not ask for, and that feature will report a missing permission.

  | Permission | Scopes |
  | --- | --- |
  | Account | Read, Write (`account`, `account:write`: SSH and GPG keys) |
  | Projects | Read, Admin (`project`, `project:admin`) |
  | Repositories | Read, Write, Admin, Delete (`repository`, `:write`, `:admin`, `:delete`) |
  | Pull requests | Read, Write (`pullrequest`, `:write`) |
  | Webhooks | Read and write (`webhook`) |
  | Pipelines | Read, Write, Edit variables (`pipeline`, `:write`, `:variable`) |
  | Runners | Read, Write (`runner`, `:write`) |
  | Snippets | Read, Write (`snippet`, `:write`) |

### 3. Add the secrets

```sh
bunx wrangler@4.176.2 login
bunx wrangler@4.176.2 secret put BITBUCKET_CLIENT_ID      # the consumer's key
bunx wrangler@4.176.2 secret put BITBUCKET_CLIENT_SECRET  # the consumer's secret
openssl rand -base64 48 | bunx wrangler@4.176.2 secret put STATE_SECRET
```

Changing `STATE_SECRET` later only interrupts sign-ins in progress. If you reset the consumer's secret, update
it here straight away: until then the app can't renew sign-ins, though nobody is signed out.

### 4. Deploy

```sh
bun run bundle   # builds without deploying
bun run deploy
curl -i https://<address>/authorize   # 400 invalid_request when it's working, 500 misconfigured if a secret is missing
```

Each address may make 60 requests a minute; more get `429`. Change that under `ratelimits` in `wrangler.jsonc`.
`namespace_id` has to be unique in your Cloudflare account.

### 5. Point the app at it

Set `EXPO_PUBLIC_OAUTH_BROKER_URL=https://<address>` when building the app. It isn't a secret.

## Running it locally

Put the three values in `.dev.vars` (ignored by git) and run `bun run dev`. The consumer's callback URL has to be
the local address, so use a separate consumer. Tests run with the app's: `bun run test workers`.

## Keep logging off

`/callback` URLs carry one-time codes. They're useless without the client secret, but don't turn on Workers
Logs, Logpush or `wrangler tail` for this Worker outside debugging.

## What it can't do

A malicious app on the same device can start its own sign-in through any public address like this one, and
Bitbucket would show BitCup's name on the consent page. That's true of every app that signs in through a custom
URL scheme. Universal links would close it, and need a domain and an associated-domains entitlement.
