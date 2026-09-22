# Getting Started

Download the latest release for your platform from the
[releases page](https://github.com/dark-magic-studios/gitmoire/releases).

gitmoire is free, open-source software and is **not signed with a paid
certificate**, so your OS asks for a few extra confirmations on first launch.

## macOS — first launch, step by step

1. Open the `.dmg` and **drag gitmoire into Applications**. Don't launch it
   from inside the dmg window — macOS would run it from a temporary sandbox
   where permissions can never be saved.
2. Launch it. macOS shows *"gitmoire" cannot be opened* with **Move to
   Trash** — this only means the app has no paid Apple certificate. Close it,
   then go to **System Settings → Privacy & Security**, scroll down, and click
   **"Open Anyway"** next to the gitmoire message. Confirm once more. This
   happens only on the very first launch.
3. When you open a repository in Desktop/Documents/Downloads, macOS asks
   *"gitmoire would like to access files in your … folder"* → **Allow**.
   One prompt per folder, then it's remembered.
4. If you connect a GitHub/GitLab account, the first git operation per app
   session asks to read the token from your Keychain → **Allow** (plain
   "Allow" — "Always Allow" has no effect on unsigned apps).

Expect **2–3 clicks total on first run**, then one folder re-confirmation
after app updates (each unsigned build has a new identity). If a permission
dialog ever loops endlessly, reset the stale records and try again:

```sh
tccutil reset All dev.gitmoire.app
```

## Windows & Linux

| Platform | First launch |
| --- | --- |
| **Windows** | SmartScreen: **More info → Run anyway** |
| **Linux** | AppImage: `chmod +x gitmoire_*.AppImage`, then run with an explicit path (`./gitmoire_*.AppImage` or `~/Downloads/gitmoire_*.AppImage`) — or install the `.deb` |

Recommended install so the bare name works from anywhere:

```sh
mkdir -p ~/.local/share/appimages ~/.local/bin
mv ~/Downloads/gitmoire_*_amd64.AppImage ~/.local/share/appimages/gitmoire.AppImage
chmod +x ~/.local/share/appimages/gitmoire.AppImage
ln -sf ~/.local/share/appimages/gitmoire.AppImage ~/.local/bin/gitmoire.AppImage
```

Then launch with `gitmoire.AppImage` (or the `gitmoire` / `gitmo` CLI launcher).
Typing the file as a bare name without a PATH entry makes zsh hand it to
mise's command-not-found handler, which fails with
`mise ERROR gitmoire.AppImage is not a valid shim`. Never follow that error's
advice with `mise use gitmoire.AppImage` — it registers a bogus tool name.
If that already happened, remove the entry and run `mise reshim` (see G46 in
DECISIONS.md).

After that, gitmoire **updates itself**: every update is cryptographically
verified (minisign) before installing, and all releases are built in public by
GitHub Actions from this source tree. No telemetry, ever.

## Connecting to a remote

gitmoire picks its credential from the **remote URL**, not from a setting:

| Remote | Credential |
| --- | --- |
| `https://host/group/repo.git` | an account in **Settings → Authentication** (a token in your OS keychain) |
| `git@host:group/repo.git` | an **SSH key** |

Adding an account does nothing for an SSH remote, and an SSH key does nothing
for an HTTPS one. If a pull or push fails, the remote URL is the first thing
to check — `git remote -v`.

### SSH keys

Settings → Authentication → SSH → **Generate a key** creates an ed25519 keypair
and shows the public key to copy into your host. Existing keys are never
overwritten — generation always picks a free filename, so a second key becomes
`gitmoire_ed25519_2` rather than replacing the first.

If your key has a name gitmoire does not try by default (`~/.ssh/id_ed25519`
and `~/.ssh/id_rsa`), set it in the **Private key** field or browse for it.

Passphrase-protected keys only work through the SSH agent, because gitmoire
never prompts for a passphrase. Run `ssh-add <key>` first, and leave
**Use the SSH agent** on.

### More than one key

Many people use a different key per host — one for work, one for personal.
That works, with one thing to know: **gitmoire does not read `~/.ssh/config`**.
The library it uses for SSH has never parsed it, so `Host` aliases and
`IdentityFile` rules that work in your terminal have no effect in the app.

Two ways to use several keys:

- **The SSH agent** (recommended) — `ssh-add key1 key2 …`. The agent offers each
  key in turn and the host picks the one it knows. Leave **Use the SSH agent**
  on. This is also the only way a passphrase-protected key can work.
- **Without the agent**, gitmoire tries your configured key first, then
  `~/.ssh/id_ed25519` and `~/.ssh/id_rsa`, then any other keypair it finds in
  `~/.ssh` — up to five in total, since SSH servers cut you off after a handful
  of failed attempts.

A key generated in gitmoire is used by gitmoire; other tools keep using
`~/.ssh/id_*` unless you point them at it with an `~/.ssh/config` entry:

```
Host github.com
  IdentityFile ~/.ssh/gitmoire_ed25519
  IdentitiesOnly yes
```
