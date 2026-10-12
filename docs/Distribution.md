# Distribution Guide

How gitmoire ships to users: signing, notarization, auto-updates, and package
managers. Steps marked **[owner]** need the project owner's accounts/keys and
cannot be automated by contributors.

## 1. Versioning & releases (works today)

**Primary flow (recommended):**

1. Fill in `CHANGELOG.md` under `[Unreleased]`.
2. From a clean `master`, run `pnpm release:patch` (or `:minor` / `:major` / `pnpm release` for interactive).
   [release-it](https://github.com/release-it/release-it) bumps `package.json`, syncs
   `src-tauri/tauri.conf.json` and `src-tauri/Cargo.toml`, promotes the changelog,
   commits, tags `vX.Y.Z` and pushes. It does **not** touch GitHub releases.
3. Run `pnpm run deploy` in the public `gitmoire-releases` repo. Its
   `build-release.yml` is the single owner of the GitHub release: it checks this repo
   out with a read-only deploy key, builds macOS (universal), Windows, and Linux bundles,
   and creates the **draft** release there (body from the new changelog section, via
   `scripts/release-notes.mjs`) with `latest.json`.
4. When the run is green, publish the draft:
   `gh release edit vX.Y.Z --draft=false --repo dark-magic-studios/gitmoire-releases` (or in the UI).

**Local build + upload (single machine, e.g. your own macOS build):**

| Command | Purpose |
| --- | --- |
| `pnpm release:build` | `tauri:build` with signing env (see `scripts/tauri-build.mjs`) |
| `pnpm release:upload` | Upload bundles under `src-tauri/target/release/bundle/` to the release for the current `package.json` version |
| `pnpm release:local` | Build then upload on this machine |

**Dry run:** `pnpm release:dry`

If an older run left duplicate or orphan draft releases for one tag, delete the extras in
GitHub — assets belong on `/releases/tag/vX.Y.Z`.

## 2. Distribution WITHOUT paid signing (the current, chosen approach)

gitmoire ships **ad-hoc signed but not notarized** — free and independent, no
Apple account. Users still get one extra step on first launch; document it
prominently (README covers this):

- **macOS**: the app isn't notarized, so Gatekeeper blocks the first open.
  Either right-click the app → **Open** → Open, or on newer macOS:
  **System Settings → Privacy & Security → "gitmoire was blocked" → Open Anyway**.
  Terminal alternative: `xattr -cr /Applications/gitmoire.app` (removes the
  quarantine flag). Tauri ad-hoc-signs the binary automatically, so it runs
  fine on Apple Silicon once past Gatekeeper.
- **Windows**: SmartScreen shows "Windows protected your PC" →
  **More info → Run anyway**.
- **Linux**: AppImage: `chmod +x gitmoire_*.AppImage` and run with an explicit
  path (`./gitmoire_*.AppImage`); `.deb` installs normally. For a permanent
  bare-name install, keep the versioned binary under
  `~/.local/share/appimages/gitmoire.AppImage` and symlink it into PATH
  (`ln -sf ~/.local/share/appimages/gitmoire.AppImage
  ~/.local/bin/gitmoire.AppImage`). A bare filename with no PATH entry falls
  through to mise's command-not-found handler on zsh + mise machines
  (`mise ERROR gitmoire.AppImage is not a valid shim`) — never fix that with
  `mise use gitmoire.AppImage`; remove the bogus entry and `mise reshim`
  instead (see G46 in DECISIONS.md).

**macOS Keychain prompts**: account tokens live in the Keychain, and the
per-build ad-hoc identity is remembered in two separate records. **TCC folder
consent** (Desktop/Documents/Downloads) lives in the TCC database and is keyed
to the signature, so it holds for the installed version. The **Keychain ACL**
lives on the token item and is keyed to that same signature, so the first git
operation that needs a token now asks at most **once per installed version**
rather than once per launch — "Always Allow" can finally record this ad-hoc
identity (an unsigned binary had none to record), and later launches of the
same build stay quiet (keyring reads are additionally cached in-process per
session; `accounts.rs` `TOKEN_CACHE`). Because the identity is per-build, an
update installs a new signature and both records re-ask once; a paid Developer
ID identity, stable across releases, is the only thing that makes either
survive updates.

**Ad-hoc code signing (DMS-012)**: the `.app` is ad-hoc signed, explicitly via
`bundle.macOS.signingIdentity: "-"` in `src-tauri/tauri.conf.json`, so the
bundler can never silently skip signing. An ad-hoc signature gives each
installed build a stable code identity for its lifetime, which is what lets
macOS TCC **remember the Desktop/Documents/Downloads consent per installed
version**: grant once, then quiet for that version — including exactly one
prompt after an update, since a new build carries a new signature. No Apple
credentials are involved (the macOS release job sets no `APPLE_*` env vars),
and release CI now fails if any produced `.app` is not valid
(`codesign --verify --strict` on every bundle — `--deep` is omitted, as Apple
deprecates it), so this cannot regress to unsigned. Ad-hoc signing is **not** a
Developer ID: it does not persist consent across updates and does not satisfy
Gatekeeper — a **Developer ID signature + notarization** remains the future,
credential-gated path for both. Recipients of a shared dmg therefore still need
right-click → **Open**
(or the `xattr -cr` one-liner above). Local builds can be signed with
`scripts/sign-macos-adhoc.sh /path/to/gitmoire.app`.

**macOS folder-access prompts (Desktop/Documents/Downloads)**: consent is
keyed to the app's code signature. One installed build → one prompt per
folder, then it persists. Each UPDATE (new ad-hoc signature) may re-ask once.
An endless prompt loop means stale/conflicting records from replaced binaries
(typical on a dev machine installing many builds): fix with
`tccutil reset All dev.gitmoire.app`, then relaunch and Allow once. Users
must drag the app out of the dmg into /Applications — running it from inside
the dmg triggers app translocation, where grants can never persist.

Security honesty: unsigned ≠ unsafe. Releases are built by public GitHub
Actions from public source, updates are minisign-verified (§3), and users can
always build from source. If the project later earns sponsorship, Apple
notarization (~$99/yr) can be added — the workflow snippet lives in git
history — purely to remove the first-launch step.

## 3. Auto-updates — ACTIVE ✅ (free, Apple-independent)

Updates are pull-based from GitHub releases and verified with the project's
**own minisign key** before installing — a tampered download will never run.

Already wired in the codebase:
- Keypair generated; **private key: `~/.tauri/gitmoire.key` on the owner's
  machine — BACK IT UP. If lost, existing installs can never update again.**
  Public key: embedded in `tauri.conf.json → plugins.updater.pubkey`.
- `tauri-plugin-updater` + `tauri-plugin-process` registered; capability
  `updater:default`, `process:default`; `bundle.createUpdaterArtifacts: true`.
- Frontend: silent check 5s after startup (`features/updater/check.ts`) →
  "Update available" toast with **Update now** (download, verify, relaunch);
  manual **Check for updates** in the Settings rail footer.
- `gitmoire-releases/.github/workflows/build-release.yml` passes
  `TAURI_SIGNING_PRIVATE_KEY(_PASSWORD)` to the build and generates `latest.json`
  from the signed artifacts.

**[owner] one-time — done**: both GitHub secrets are configured (releases since
0.2.0 ship `.sig` files and `latest.json`):
- `TAURI_SIGNING_PRIVATE_KEY` — the contents of `~/.tauri/gitmoire.key`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` — set to an **empty value** (required:
  without the env var Tauri tries an interactive prompt and headless builds fail).

## 4. Homebrew cask **[live — own tap]**

Published at `dark-magic-studios/homebrew-tap` (`Casks/gitmoire.rb`). Install:

```sh
brew install --cask dark-magic-studios/tap/gitmoire
```

One command only: the cask runs `xattr -cr` on the installed app in a
`postflight` block, clearing the Gatekeeper quarantine automatically (needed
because the app is unsigned; recent Homebrew removed `--no-quarantine`).
Own-tap casks may do this — homebrew/cask proper would reject it, so when the
cask eventually moves there, signing/notarization must replace the postflight.

**On every release** the cask must be bumped: update `version` and `sha256`
(`shasum -a 256` of the new universal dmg) in
`dark-magic-studios/homebrew-tap/Casks/gitmoire.rb`. The cask sets `auto_updates true`
(the app self-updates), so tap users who installed once still get new versions
in-app; the bump matters for fresh installs. Add this to the release checklist.

Once the project has traction (75+ stars, 30+ forks) AND the app is
signed/notarized, submit to homebrew-cask proper for
`brew install --cask gitmoire`.

## 5. Website (live)

- Live at `https://gitmoire.app/` (Astro, static, GitHub Pages via
  `.github/workflows/website.yml`; custom domain + HTTPS enforced).
- Sections: hero with graph screenshot, features, gallery, performance, AI,
  install (per-OS download cards + terminal one-liners with copy buttons),
  open-source, final CTA.
- Docs are rendered on-site at `/docs/` directly from `docs/*.md` (see
  `apps/website/src/content.config.ts`) — edit a doc and the site updates on
  the next deploy; no duplication.
- SEO: meta/OG/JSON-LD, sitemap, Google Search Console verified
  (URL-prefix property), `robots.txt` → `sitemap-index.xml`.
- Launch/verification runbook: `docs/Launch-Checklist.md`.
