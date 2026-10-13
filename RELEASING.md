# Releasing gitmoire

How a version goes from `master` to a published GitHub release that existing
installs auto-update to. For signing, notarization, and package-manager detail
see [`docs/Distribution.md`](docs/Distribution.md); the mandatory version-sweep
also lives in `MEMORY.md` §10.

## TL;DR

```sh
# 1. Write the release notes under [Unreleased] in CHANGELOG.md
# 2. From a clean master that is pushed and in sync:
pnpm release:patch     # or release:minor / release:major / release (interactive)
# 3. Wait for the Release workflow to build all platforms into a draft
# 4. Publish:
pnpm release:publish
```

## Prerequisites

- A clean working tree on `master`, with the remote tracking branch pushed.
  release-it refuses to run otherwise (`requireCleanWorkingDir`,
  `requireUpstream`).
- `pnpm install` already run (the `before:init` hook runs `pnpm typecheck`).
- `gh` authenticated (`gh auth login`) for the local upload/publish scripts.
- GitHub secret `TAURI_SIGNING_PRIVATE_KEY` is configured on
  `dark-magic-studios/gitmoire-releases` (the key has an empty password). The private key itself is `~/.tauri/gitmoire.key` on the owner's
  machine — back it up; if lost, existing installs can never update again.

## The normal release

### 1. Write the changelog

Add the release notes under `## [Unreleased]` in `CHANGELOG.md`. This is not
optional: `scripts/release-promote-changelog.mjs` fails the release if
`[Unreleased]` is empty. Use themed sections consistent with prior releases.

### 2. Run release-it

```sh
pnpm release:patch   # 0.5.0 -> 0.5.1
pnpm release:minor   # 0.5.0 -> 0.6.0
pnpm release:major   # 0.5.0 -> 1.0.0
pnpm release         # interactive: pick the bump
pnpm release:dry     # full dry run, no writes
```

Driven by `.release-it.cjs`, it will:

1. `before:init` — run `pnpm typecheck` (aborts on failure).
2. Bump the version in `package.json`.
3. `after:bump` — run `scripts/release-sync-versions.mjs` (writes
   `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock`),
   then `scripts/release-promote-changelog.mjs` (rolls `[Unreleased]` into
   `## [X.Y.Z] — <date>`), then stages those files.
4. Commit `chore: release vX.Y.Z`, create the annotated tag `vX.Y.Z`, and
   `git push --follow-tags`.

release-it deliberately does **not** create a GitHub release
(`github.release: false`) — doing both raced the workflow and produced
duplicate drafts for one tag.

### 3. Build in the public releases repo

This repo has no GitHub Actions. Builds run on free hosted runners in
`dark-magic-studios/gitmoire-releases`; from a checkout of that repo:

```sh
pnpm run deploy            # builds master at the version in package.json
pnpm run deploy v0.9.2     # or a specific tag
```

(`pnpm deploy` without `run` is a pnpm built-in.) The `build-release` workflow
checks this repo out with a read-only deploy key and:

- extracts the new section via `scripts/release-notes.mjs` and creates (or
  reuses) a **draft** release named `gitmoire vX.Y.Z` in the releases repo;
- builds macOS (universal), Ubuntu, and Windows, attaching every bundle plus
  `latest.json` and the `.sig` files;
- patches linuxdeploy on Linux (`NO_STRIP=1`, `APPIMAGE_EXTRACT_AND_RUN=1`);
- verifies macOS ad-hoc signatures and the AppImage's libwayland-free contents.

Secrets and the security rules live in that repo's README.

### 4. Publish

Once the run is green, mark the release non-draft:

```sh
gh release edit vX.Y.Z --draft=false --repo dark-magic-studios/gitmoire-releases
```

Or publish from the GitHub UI. Only after this does the updater endpoint
(`.../releases/latest/download/latest.json`) serve the new version.

## Version lives in more places than the manifests

`release-sync-versions.mjs` handles the build manifests, and
`release-promote-changelog.mjs` handles the changelog section. The rest of the
sweep is manual and **mandatory** — a release is not done until every item says
the new version. Verify with:

```sh
grep -rn "<OLD_VERSION>" --exclude-dir={node_modules,target,test-results,dist} .
```

Only `CHANGELOG.md` history and genuinely historical prose may still match.

1. `package.json` + `src-tauri/tauri.conf.json` + `src-tauri/Cargo.toml`
   + `src-tauri/Cargo.lock` — automated.
2. `.github/ISSUE_TEMPLATE/bug_report.yml` version placeholder.
3. `CHANGELOG.md` — the promoted section **and** the compare links at the
   bottom (these have been forgotten before; 0.5.0/0.6.0 were missing until
   0.6.1).
4. `README.md` — the three pinned install commands (macOS dmg, Windows exe,
   Linux AppImage).
5. `docs/Distribution.md` — Homebrew cask example.
6. `docs/Roadmap.md` — "Updated for vX" header + "Shipped" range, moving newly
   shipped items out of "Next".
7. `CLAUDE.md` — test counts in §9 and the §5/§6 subsystem map for anything
   that shipped.
8. `dark-magic-studios/homebrew-tap` repo —
   `Casks/gitmoire.rb` `version` + `sha256` (`shasum -a 256` of the new
   universal dmg, **after** artifacts are published). See
   `docs/Distribution.md` §4.

## Release notes house template

The owner rejects ad-hoc formats — follow a published release (e.g. v0.3.0):

1. Themed opening line ("The X release. …") plus the standing updater sentence:
   > Already on gitmoire? **Your app will offer this update by itself** — one
   > click, signature-verified. 🏛️
2. `## Highlights` — emoji-prefixed bold titles, written as user benefits in
   narrative voice, **not** changelog Added/Changed categories.
3. `## Fixed` — plain bullets that lead with the user-visible symptom.
4. Optional `## Removed` / `## Notes`.
5. `## Install` — Platform/File table with this version's exact artifact names.
6. Footer: first-launch guide · changelog · issues links.

Never paste raw CHANGELOG sections as release notes.

## Local / single-machine release

For when you build on your own machine instead of (or in addition to) CI:

| Command | Purpose |
| --- | --- |
| `pnpm release:build` | `scripts/tauri-build.mjs` — `tauri build` with the signing env and Linux patches |
| `pnpm release:upload` | Upload everything under `src-tauri/target/release/bundle/` to the release for the current `package.json` version (needs `gh auth` or `GITHUB_TOKEN`) |
| `pnpm release:local` | `release:build` then `release:upload` |
| `pnpm release:mac` | build, then open the dmg folder |
| `pnpm install:mac` | copy the built `.app` into `/Applications` and launch |

**Gotchas**

- **Quit the running app before `tauri:build`.** The `.dmg` bundler is flaky
  while the app runs; the `.app` still builds.
- **Updater signing makes `tauri build` exit 1 after producing bundles** unless
  `TAURI_SIGNING_PRIVATE_KEY` is exported (`TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
  empty). The `.app`/`.AppImage` is still usable. `scripts/tauri-build.mjs`
  tolerates this on Linux once the `.AppImage` exists — export the key for a
  clean exit everywhere.
- **Linux AppImage:** `tauri dev` never bundles; use `pnpm tauri:build`. The
  wrapper sets `NO_STRIP=1` and patches linuxdeploy, without which the old
  `strip` chokes on Arch's `.relr.dyn` sections and no `.AppImage` is produced.
- `source ~/.cargo/env` before cargo if rustup isn't already on `PATH`.

## Updater and signing

- Updates are pull-based from GitHub releases, verified against the project's
  own minisign key embedded at
  `tauri.conf.json → plugins.updater.pubkey`. Endpoint:
  `https://github.com/dark-magic-studios/gitmoire-releases/releases/latest/download/latest.json`.
- Builds are **ad-hoc signed, not notarized**: `bundle.macOS.signingIdentity:
  "-"` in `src-tauri/tauri.conf.json`, no `APPLE_*` credentials needed. Consent
  (TCC folders, Keychain ACLs) persists per installed version and may re-ask
  once after an update. Developer ID + notarization is the future path.
- `bundle.createUpdaterArtifacts: true` makes CI emit and upload the `.sig`
  files and `latest.json` alongside the bundles.

## After publishing

- Confirm the installed app's updater offers the new version (its version
  flips), and that `gitmoire.app` / the releases page show it.
- Bump the Homebrew tap (§ version sweep item 8).
- If an older run left duplicate or orphan draft releases for one tag, delete
  the extras — assets belong on `/releases/tag/vX.Y.Z`.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| release-it refuses to start | commit/stash changes and ensure the upstream branch is in sync; it requires a clean tree and upstream |
| `[Unreleased] is empty` | add the release notes to `CHANGELOG.md` before running the bump |
| Two draft releases for one tag | release-it should never create one; delete the duplicate and keep `github.release: false` |
| CI green but updater sees nothing | the release is still a draft — run `pnpm release:publish` |
| `tauri build` exits 1 with bundles present | updater signing key not exported; export `TAURI_SIGNING_PRIVATE_KEY` / empty password, or ignore if the bundle you need exists |
| Homebrew users on the old version | cask bump only affects fresh installs; existing installs self-update, so tap `version`/`sha256` lag is expected until bumped |

## Public releases repo

Source is private. The `build-release` workflow in the public
`dark-magic-studios/gitmoire-releases` repo checks this repo out (read-only deploy key
or fine-grained PAT) and publishes installers and `latest.json` there. All secrets live in
that repo; this repo needs only the deploy key added under *Settings → Deploy keys*
(see the releases README). The landing page and the Tauri updater both read from it.
