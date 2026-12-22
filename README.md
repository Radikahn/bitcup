# BitCup

A mobile client for Bitbucket Cloud: review and merge pull requests, browse code, and watch pipelines from
your phone.

BitCup is an independent project. It is not made, endorsed or supported by Atlassian. Bitbucket is a trademark
of Atlassian.

## Development

Needs [bun](https://bun.sh), Xcode 27 and CocoaPods.

```sh
bun install
./scripts/build-dev-client.sh   # once, and after native dependency changes
bun start
```

Install `build/dev-client/BitCup.app` on a simulator, open it, and choose **Try the demo**. No Bitbucket account
is needed.

To run it on your own iPhone, plug it in and use [just](https://just.systems): `just doctor` says what is missing,
`just install` builds, signs and installs a release build. You need Developer Mode on the phone and an Apple
Development certificate, which Xcode makes for any Apple ID under Settings > Accounts > Manage Certificates.

`bun run check` runs type checking, linting and tests. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).
