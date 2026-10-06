# gitmoire design system — TTY specification

> **Status:** proposed 2026-09-24. This is the target design language for the desktop app.
> Where it disagrees with `uikit-reference.md` or `docs/UI-Guidelines.md` (radii, the
> Inter/mono split, "no unicode symbols", glass, ornament), **this file wins**. Tokens
> still live in `src/tokens.css` / `src/themes.css`; this file says what they are for.

gitmoire should feel like a well-made terminal program that happens to have a mouse:
lazygit's panes, htop's key bar, `git log --graph --decorate`'s vocabulary. Retro in
structure (monospace grid, box-drawing, inverse-video cursor) and modern in behaviour
(fast, readable, accessible).

## 0. Principles

1. **Keyboard first, mouse welcome.** Every action has a key, and the key is printed on screen. The mouse is a shortcut, never the only path.
2. **Text is the interface.** Monospace grid, literal labels, real Git words. An icon earns its place only where text would be slower to scan (file types, agents, dense rows).
3. **Structure is drawn with characters.** Panes, trees, rules, spinners and progress use box-drawing and block glyphs, not shadows, blur or gradients.
4. **One cursor.** Exactly one pane is focused and exactly one row in it holds the cursor. You can always see where the next keypress goes.
5. **Instant.** State changes (focus, selection, hover) don't animate. Motion is reserved for things that are actually running.

---

## 1. Keyboard contract

### 1.1 Focus model

The repository window has four **panes**: `1` sidebar · `2` graph · `3` inspector · `4` terminal.

| Key | Action |
| --- | --- |
| `1`–`4` | Focus that pane (lazygit convention). `mod+1…9` stays "switch repository". |
| `Tab` / `Shift+Tab` | Next / previous pane when focus is on a pane's list, not inside an input or dialog. |
| `Esc` | Clear the pane's filter; if already clear, return focus to the graph. |

- The focused pane draws a **double border in `--primary`** and a bright title. Unfocused panes use a single `--border` line and a muted title.
- Each list is **one tab stop** (roving tabindex, or `aria-activedescendant` for virtualised lists). Buttons inside rows are `tabIndex={-1}`. They're reachable through the row's key bindings and menu, not by tabbing.

### 1.2 List grammar (same in every pane)

| Key | Action |
| --- | --- |
| `j` / `k` · `↓` / `↑` | Move cursor |
| `g g` / `G` · `Home` / `End` | First / last row |
| `ctrl+d` / `ctrl+u` · `PgDn` / `PgUp` | Half page |
| `{` / `}` | Previous / next group (sidebar section, Home list, file tree folder) |
| `←` / `→` | Collapse / expand (trees); `→` also opens detail (graph) |
| `Enter` | **Primary action** of the row (checkout, open, view commit) |
| `Space` | **Secondary action**: toggle, multi-select, stage |
| `.` · `Menu` key · `Shift+F10` | Open the row's action menu. It lists every action with its key. |
| `/` | Focus this pane's filter · `n` / `N` next / previous match |
| `mod+C` (row focused) | Copy the row's primary identifier (hash, branch name, path) |
| `?` | Key map for the focused pane (overlay) |
| `:` | Command palette (alias of `mod+K`) |

Existing global single-letter actions (`f` fetch, `l` pull, `p` push, `a` stage all, `d` discard, `c` commit box,
`e` amend, `y` yolo amend, `r` reset, `m`/`i` merge pickers, `b`/`w`/`t` create branch/worktree/tag, `h` home) keep
working everywhere. The list grammar above uses **only keys that no global uses** (`j k g G n N { } / ? : .`, digits,
arrows, `Enter`, `Space`). That's why there are no vim `h`/`l` and no `y` yank: a key must never mean two things
depending on which pane has focus.

Every binding, global or pane, is declared once in a shortcut registry (new: `src/shared/keymap.ts`, replacing the
inline `useShortcuts` arrays). The `?` overlay, the key bar, the palette and Settings → Incantations all render from it,
and a unit test fails on duplicate combos within a scope.

### 1.3 Mouse parity rules

| Mouse gesture | Required keyboard equivalent |
| --- | --- |
| Double-click | `Enter` |
| Right-click / context menu | `.` / `Menu` / `Shift+F10` |
| Hover-revealed button (`opacity-0 group-hover`) | Shown when the row holds the cursor, *and* listed in the row menu |
| Drag branch onto branch | `m` / `i` pickers pre-filled with the cursor row |
| Tooltip that teaches a gesture ("double-click to…") | Must print the key instead: `⏎ checkout · . actions` |

### 1.4 Printing keys

- `Kbd` renders as a bracketed key: `[⏎]`, `[⌘K]`, `[g g]`. One cap per chord, space-separated for sequences.
- **Key bar**: a 1-row strip above the status bar lists 6–8 keys for the focused pane, htop-style:
  `⏎ checkout  . menu  / filter  n new  ? keys`. It can be turned off in Settings, and it's on by default.
- Menus right-align the key for every item. The palette shows the key for every command.

---

## 2. Typography

| Token | Value | Use |
| --- | --- | --- |
| `--font-ui` | `'JetBrains Mono', ui-monospace, …` (already bundled via `@fontsource`) | **All chrome**: panes, rows, buttons, menus, badges, status bar |
| `--font-prose` | `'Inter Variable', system-ui, …` | Paragraphs longer than one line: dialog bodies, settings descriptions, AI explanations |
| `--font-mono` | same as `--font-ui` | Code, diffs, terminal (unchanged) |

- **Scale (px):** 11 metadata · 12 labels, rows · 13 base · 16 pane headings on Home · 20 dialog titles. Nothing larger except ASCII art.
- **Weights:** 400 body · 500 emphasis (HEAD, selected) · 700 pane titles. Never 300 or below.
- **No tracking changes on monospace.** Drop `tracking-wide` from uppercase headings, because it breaks the character grid.
- **Ligatures off** in the UI (`font-variant-ligatures: none`). They corrupt ASCII art and make `->`/`!=` in branch names ambiguous. Code views may keep them (user setting).
- **Measure in `ch`.** Fixed columns are sized in characters: hash `8ch`, relative date `4ch` (`12m`, `3d`, `2y`), counts right-aligned with `tabular-nums`.
- The user's *Interface font* setting overrides `--font-ui`, and the app must stay usable with a proportional font.

---

## 3. Colour

Themes and accents stay as they are (`themes.css`, `ACCENTS`). The TTY language adds **roles**, each of which defaults to an existing token, so every theme works without edits:

| Role token | Default | Meaning (mirrors `git log --decorate`) |
| --- | --- | --- |
| `--term-hash` | `--syntax-number` | commit hashes |
| `--term-head` | `--primary` | HEAD, cursor, focused pane border |
| `--term-ref-local` | `--success` | local branches |
| `--term-ref-remote` | `--info` | remote-tracking branches |
| `--term-ref-tag` | `--syntax-type` | tags |
| `--term-dim` | `--faint-foreground` | tree guides, rules, unfocused borders |
| `--cursor-bg` / `--cursor-fg` | `--foreground` / `--background` | **inverse video** cursor row in the focused pane |

- **Cursor row:** inverse video in the focused pane. In unfocused panes the cursor row keeps a `--primary/15` fill with a 1-char `▌` marker (the "hollow cursor" of an unfocused terminal).
- **Multi-selection:** `--primary/15` fill plus `●` in the gutter. The cursor and the selection are separate things and must look different.
- **Optional phosphor themes** (later): *Phosphor* (green on black) and *Amber* (amber on black). They're ordinary themes in `themes.css`.
- **CRT effects** (scanlines, glow, curvature) are an opt-in setting, Home and splash only, never over data, and off under reduce motion.

---

## 4. Shape, borders, elevation

| Token | TTY value | Was |
| --- | --- | --- |
| `--radius` | `0` | `0.5rem` |
| `--shadow-soft` | `none` (overlays use a border) | blurred 32px shadow |
| `--border-focus` | `3px double hsl(var(--primary))` | new |

- **Panes** are boxes with the title in the top border, lazygit-style (see §7 `Pane`).
- **No glass.** `.glass-bar`, `.glass-panel` and `.glass-chrome` become solid `--surface`. `backdrop-filter` is not used anywhere in chrome.
- **No gradients.** Graph lane tails become a flat 8% lane tint, or are off (they're already a user toggle).
- **No background art behind data.** The graph logo backdrop and `TemplePattern` are Home/splash only.
- Avatars, where kept, are square.

---

## 5. Glyphs and ASCII art

### 5.1 Allowed characters

| Set | Range | Use |
| --- | --- | --- |
| Box drawing | U+2500–257F `─│┌┐└┘├┤┬┴┼═║╔╗╚╝` | pane frames, tree guides, rules |
| Block elements | U+2580–259F `█▌▐░▒▓` | cursor marker, progress, wordmark |
| Braille | U+2800–28FF `⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏` | spinner |
| Arrows and markers | `↑↓←→ ● ○ ◆ ◇ ✓ ✗ ›` | ahead/behind, graph markers, results, prompt |
| Key glyphs | `⌘ ⇧ ⌥ ⌃ ⏎ ⌫` | inside `Kbd` only |

**Emoji stay banned**, in the UI, docs and commit messages.

### 5.2 Where ASCII art goes

| Place | Art | Max size |
| --- | --- | --- |
| Home hero | figlet **ANSI Shadow** wordmark | 7 × 60 |
| Splash, About, status bar "home" chip | figlet **Calvin S** wordmark | 3 × 20 |
| Empty states | small scene per state (§7 `EmptyState`) | 5 × 32 |
| Trees (sidebar, file explorer) | `├─ └─ │` guides | per row |
| Busy / progress | braille spinner, `[████░░░░] 50%` | 1 row |
| Section rules | `── Recent ─────────` | 1 row |

Never: ASCII in place of an action icon, decoration inside graph or diff rows, or art that wraps.

```
 ██████╗ ██╗████████╗███╗   ███╗ ██████╗ ██╗██████╗ ███████╗
██╔════╝ ██║╚══██╔══╝████╗ ████║██╔═══██╗██║██╔══██╗██╔════╝
██║  ███╗██║   ██║   ██╔████╔██║██║   ██║██║██████╔╝█████╗
██║   ██║██║   ██║   ██║╚██╔╝██║██║   ██║██║██╔══██╗██╔══╝
╚██████╔╝██║   ██║   ██║ ╚═╝ ██║╚██████╔╝██║██║  ██║███████╗
 ╚═════╝ ╚═╝   ╚═╝   ╚═╝     ╚═╝ ╚═════╝ ╚═╝╚═╝  ╚═╝╚══════╝

┌─┐┬┌┬┐┌┬┐┌─┐┬┬─┐┌─┐
│ ┬│ │ ││││ ││├┬┘├┤
└─┘┴ ┴ ┴ ┴└─┘┴┴└─└─┘
```

### 5.3 Implementation rules

- Art lives as string constants in `src/ascii/*.ts`, generated once with figlet and committed. There's **no figlet runtime dependency**.
- Render with `<AsciiArt art={…} label="gitmoire" />`: a `<pre aria-hidden>` plus a visually hidden label, `white-space: pre`, `line-height: 1`, ligatures off, `font-size` clamped so the art never wraps. Below its minimum width, fall back to the compact art or plain text.
- A unit test asserts every art constant has equal line widths and only allowed characters.

---

## 6. Icons

Three tiers, each with one owner module.

### 6.1 Action icons (buttons, menus, status)

Lucide (`lucide-react`) until the replacement is chosen (see the audit's recommendations). The TTY rules apply to any set:
stroke 1.5, 14px in rows and menus, 16px in controls, `currentColor`, `aria-hidden` next to a text label. **Toolbars
prefer labels with keys over icons**: `[f] fetch  [l] pull  [p] push`.

### 6.2 File and tech icons: `devicons-react`

- **Owner:** `src/components/FileIcon.tsx` (existing). It's the only module that imports from `devicons-react`.
- **Deep imports only:** `import TypescriptPlain from 'devicons-react/lib/icons/TypescriptPlain'`. The package is CommonJS and its root index `require`s all 1,872 icons.
- **Monochrome by default:** use the `Plain` variant with `color="currentColor"`, so icons follow the row's text colour and the inverse-video cursor. `Original` (brand colours) is behind the setting *Coloured file icons*.
- **Resolution order:** exact filename (`Dockerfile`, `Cargo.toml`→Rust, `package.json`→npm, `pnpm-lock.yaml`→pnpm, `tauri.conf.json`→Tauri, `vite.config.*`→Vite, `.gitignore`→Git), then extension, then the current Lucide mapping as fallback.
- 14px in rows, 16px in tabs, `aria-hidden`. The filename text is the label.

### 6.3 Agent and brand icons

- **Agents** (Claude Code, Codex CLI, Gemini CLI, OpenCode, Antigravity: `CLI_AGENTS`): vendor the mono SVGs from
  [`@lobehub/icons-static-svg`](https://www.npmjs.com/package/@lobehub/icons-static-svg) (MIT; files `claudecode.svg`,
  `codex.svg`, `geminicli.svg`, `opencode.svg`, `antigravity.svg`) into `src/brands/` as `currentColor` React components
  behind `<AgentIcon id={cliAgentId} />`. **Don't** use `@lobehub/icons`: it peers on React 19 and antd, and this app is
  React 18.
- **Forges** (GitHub, GitLab, Bitbucket, Gitea): devicons `…Original` / `…Plain` through `<BrandIcon>`, replacing the ad-hoc `providerIcon()` in `AccountsTab.tsx`.

---

## 7. Components (new or changed)

### `Pane`

```
╔═[2] graph ══════════════════════════ 1,204 commits ═╗   focused: double, --primary
║ ...                                                 ║
╚═════════════════════════════════════════════════════╝
┌─[1] branches ─────────────────────────────────── 12 ┐   unfocused: single, --border
```
Props: `index`, `title`, `meta`, `focused`. The title sits in the top border, drawn with CSS borders plus a
`legend`-style label rather than text glyphs, so it resizes cleanly.

### `Kbd` / `KeyBar`

```
[⏎] checkout  [.] menu  [/] filter  [n] new branch  [?] keys
```

### `Button`, TTY variant

```
[ Open repository… ]     default: 1px border, inverse on focus/hover
[ Delete ]               danger: --danger text, inverse --danger on focus
```
No fills at rest. Focus is inverse video, and the `ring` is removed.

### `RefTag` (replaces pill `Badge` in the graph and sidebar)

```
HEAD → main   origin/main   tag: v1.4.0   stash@{0}   +3
```
Plain coloured text using `--term-ref-*` in a 1px bracketed frame. HEAD reads `HEAD → name` in `--term-head`.
Chips are focusable only through the row (`.` menu lists checkout, reset, delete…).

### Tree guides

```
▾ feat/
│ ├─ graph-ascii
│ └─ keybar
└─ fix/login
```

### `Spinner` and `Progress`

`⠋ fetching origin…` (80ms per frame; static `…` under reduce motion) · `[██████░░░░]  60%  receiving objects`

### `EmptyState`

```
   ┌──────┐
   │ ░░░░ │  no tags yet
   └──┬───┘  mark releases so they stand out in the graph
      ╵      [t] new tag
```
Art (≤5 lines) on the left, one sentence and one key action on the right.

### `CommandLine` (status bar, left)

`$ git push origin main  ✓ 1.2s`. The last Git command gitmoire ran, verbatim. It stays honest, it's copyable, and it teaches Git.

---

## 8. Motion

| Thing | Motion |
| --- | --- |
| Focus, selection, hover, cursor move | **none** (0ms) |
| Text cursor in inputs | block cursor, `steps(1)` blink, 1s |
| Spinner | braille, 80ms per frame |
| Pane / dialog open | 120ms, opacity only, linear |
| Home hero | one typewriter reveal per session, ≤600ms total |

Reduce motion: cursor solid, spinner static, no typewriter. The existing `.reduce-motion` rules extend to these.

## 9. Copy

Sentence case stays. In addition:
- Show the Git command being run in busy labels and the `CommandLine`.
- Key bar labels are verbs, lowercase and short: `checkout`, `menu`, `filter`.
- Numbers, not adjectives: `↑2 ↓1`, `12 files`, `3d`.

## 10. Accessibility

- ASCII art and icons are `aria-hidden`, and the text next to them (or a hidden label) carries the meaning.
- Lists are `listbox`/`tree` with roving focus. The cursor row gets `aria-selected`, and multi-select gets `aria-multiselectable`.
- Inverse video must meet 4.5:1 in every theme. Add it to the theme contrast test.
- No keyboard traps: `Esc` always leaves a filter, menu or overlay.

## 11. Token delta (to land in `tokens.css`)

```css
:root {
  --font-ui: var(--font-mono);
  --font-prose: 'Inter Variable', 'Inter', system-ui, sans-serif;
  --radius: 0;
  --border-focus: 3px double hsl(var(--primary));
  --term-hash: var(--syntax-number);
  --term-head: var(--primary);
  --term-ref-local: var(--success);
  --term-ref-remote: var(--info);
  --term-ref-tag: var(--syntax-type);
  --term-dim: var(--faint-foreground);
  --cursor-bg: var(--foreground);
  --cursor-fg: var(--background);
}
```
`--shadow-soft: none` and the solid `glass-*` classes are set per theme block so that the change stays revertible.

## 12. Rollout order

1. Tokens, `Kbd`, `KeyBar`, the shortcut registry (`?` overlay, key bar and palette all read it).
2. Sidebar and graph: `Pane`, roving focus, list grammar, `RefTag`, tree guides.
3. Home: ASCII hero, numbered recents, key-driven actions.
4. `FileIcon` → devicons; `AgentIcon`/`BrandIcon`.
5. Inspector, diff, dialogs, settings.
6. Update `uikit-reference.md` and `docs/UI-Guidelines.md` to point here.
