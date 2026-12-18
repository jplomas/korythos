# Contributing to Korythos

This repository contains Korythos, a QRL-only port of the upstream
Hardhat/Buidler v1.3.3 codebase.

## Project Structure

The active package is `packages/buidler-core`, published as `@theqrl/korythos`.
The fork intentionally targets QRL/Zond only. Do not add dual Ethereum/QRL
paths unless the boundary is an unmodified external dependency.

## Install

Run this from the repository root:

```sh
npm install
```

## Build And Test

For the active core package:

```sh
cd packages/buidler-core
npm run build-test
npm run lint
npm test
```

The root scripts still delegate through the workspace, but most day-to-day work
should be verified directly in `packages/buidler-core`.

The tests run on the released `@theqrl` runtime packages that `npm install`
puts in place; no `qrljs-monorepo` checkout is needed, locally or in CI. To
test an unreleased runtime, set `QRLJS_MONOREPO_PATH` to a BUILT
`qrljs-monorepo` checkout; the override is optional, and when set it is
authoritative and never falls back to the released packages.

## Dependencies

The packages are npm workspaces, and one `package-lock.json` at the root of the
repository says what is installed. It is committed: CI and the release install
from it with `npm ci`, so what is tested and what is published is built with
the same dependencies. A change to a `package.json` is committed together with
the lockfile that `npm install` then writes.

The lockfile is not part of what is published. An installation of Korythos
resolves the version ranges of its `package.json`, as with any npm package.

## Releases

Both packages are released together, at one version, from the `main` branch.

1. Set the new version in `packages/buidler-core/package.json` and
   `packages/buidler-web3/package.json`, and the range of `@theqrl/korythos` in
   the `devDependencies` and `peerDependencies` of the latter if it has to
   follow. Run `npm install` to bring the lockfile up to date, and open a pull
   request.
2. Merge the pull request into `main`.

The `Release` workflow (`.github/workflows/release.yml`) does the rest on each
push to `main`: it runs CI, and then, for a version that npm does not have yet,
publishes `@theqrl/korythos` and then `@theqrl/korythos-web3` under the `latest`
tag, waits until the registry serves them, and makes a GitHub release for each
(`@theqrl/<package>@<version>`). A push that changes no version publishes
nothing.

A release that stopped part way is run again from the Actions tab
(`Run workflow`): what was published and released is left as it is.

### Trusted publishing

The workflow publishes with npm trusted publishing (OIDC), from the
`npm-publish` environment: there is no npm token in the repository. Each of the
two packages needs this workflow set as its trusted publisher on npm.

### By hand

```bash
node scripts/release.js --plan
node scripts/release.js --publish=<tag> [--otp=<code>]
```

A package that npm has at the version already is skipped.

With `--publish=latest`, a version older than the one npm serves as `latest`
is published under the tag `backfill` instead, so that `latest` never moves
back. Any other tag is used as it is given: `--publish=next` publishes under
`next`, whatever the version.

The script publishes to npm only, and makes no GitHub release. After a publish
by hand, run the `Release` workflow on `main` from the Actions tab
(`Run workflow`). It looks at one version only, the one that the
`package.json` files on `main` name: where a package is on npm at that version
and has no GitHub release, the release is made, of the commit the package was
published from.

A GitHub release is made by hand in two cases:

- The version is no longer the one on `main`, because `main` has moved on to a
  later version. The workflow does not look for it.
- The workflow stops because npm does not say which commit the package was
  published from (no `gitHead`), or because that commit is not in this
  repository.

In both, make the release of the commit that was published:

```bash
gh release create "@theqrl/<package>@<version>" --repo theQRL/korythos --target <commit> --title "@theqrl/<package>@<version>" --generate-notes
```

GitHub can only make a release of a commit that this repository has. Where the
commit is missing from it, as after a publish from a fork or from a branch
that was never pushed, bring it in first. Find a clone that still has it (the
one the package was published from, or the fork), and check there:

```bash
git cat-file -e <commit>^{commit}
```

If that succeeds, push the commit to a branch of this repository, and then
make the release as above:

```bash
git push https://github.com/theQRL/korythos.git <commit>:refs/heads/release/<version>
```

If no clone has the commit any more, it cannot be recovered, and no release
can be made of it. Do not make the release of another commit in its place: it
would name source that the package was not built from. Leave the version
without a GitHub release; the package on npm is not affected.

## Development Rules

- Keep commits functional and reviewable.
- Prefer QRL-native names, RPC methods, address handling, and signing paths.
- Avoid reintroducing legacy in-memory EVM support; live go-qrl HTTP networks
  are the supported execution target for now.
- Keep temporary local package workarounds out of commits.
