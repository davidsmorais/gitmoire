import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { agents, terminals, panes, focused, spaces, run, theme, shared, setShared, setAgentOrder, layout, window, exec, readTextFile, home, knownAgents } from "herdr";

const icon = (name) => `mods/gitmoire-graph/icons/${name}.svg`;
const PRIMARY = "#8b15f9", DANGER = "#ef4343", WARNING = "#fbbd23", INFO = "#0da2e7", FAINT = "#656d7b";
const STATUS_HEX = { blocked: DANGER, done: WARNING, working: INFO, idle: FAINT };
const RANK = { blocked: 4, done: 3, working: 2, idle: 1 };
const SECTIONS = [
  { rank: 4, label: "Needs you", status: "blocked" },
  { rank: 2, label: "Working", status: "working" },
  { rank: 3, label: "Done", status: "done" },
  { rank: 1, label: "Idle", status: "idle" },
];
const avatarPath = (seed) => {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return `mods/gitmoire-graph/icons/avatars/w${h % 16}.svg`;
};
// Same seed-per-client rule as gitmoire's resolveAgentStyle: known clients
// wear their seeded wizard (icons/clients/<id>.svg, hat/cape in the client
// colour); unknown clients fall back to a varied wizard seeded by session.
const KNOWN_CLIENTS = new Set(["claude", "codex", "gemini", "opencode", "antigravity", "cursor"]);
function clientIdOf(key, app) {
  const s = `${key ?? ""} ${app ?? ""}`.toLowerCase();
  for (const id of KNOWN_CLIENTS) if (s.includes(id)) return id;
  if (s.includes("claude")) return "claude";
  return null;
}
function avatarFile(seed, hint) {
  const client = hint ? clientIdOf(hint.key, hint.app) : null;
  return client ? `mods/gitmoire-graph/icons/clients/${client}.svg` : avatarPath(seed);
}
const statusColor = (t, status) => t[status] ?? STATUS_HEX[status] ?? FAINT;
const normalizeRepoKey = (p) => (p ?? "").replace(/\\/g, "/").replace(/^\/\/\?\/+/, "").replace(/\/+$/, "").toLowerCase();
const basename = (p) => (p ?? "").split(/[\\/]/).filter(Boolean).pop() ?? "";

function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}
const narrow = () => (findNode(layout(), "sidebar")?.size?.px ?? Infinity) < 160;

function toggleSidebar() {
  const width = findNode(layout(), "sidebar")?.size?.px;
  if (!narrow()) setShared("sidebar.width", width);
  setShared("sidebar.collapsed", !narrow());
  run("layout.resize", { id: "sidebar", px: narrow() ? (shared("sidebar.width") ?? 268) : window()?.platform === "macos" ? 76 : 44 });
}

const clean = (s) => (s ?? "").replace(/^(?:\[ [!.] \] |[✋⏳]\uFE0F?(?=\s)|(?!(?:\p{Emoji}\uFE0F|[#*]\u20E3))[^\p{L}\p{N}\p{Ps}\p{Pi}\p{Emoji_Presentation}])+/u, "").trim();

function duration(ms) {
  if (!(ms > 0)) return "";
  const m = Math.floor(ms / 60000);
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

export default class GitmoireAgents extends View {
  init(_props, cx) {
    this.folded = new Set();
    this.changed = new Map();
    this.seen = new Map();
    this.repoRoots = new Map();
    this.logoIndex = null;
    this.known = null;
    try { this.previous = JSON.parse(shared("gitmoire-agents.previous") ?? "[]"); } catch { this.previous = []; }
    cx.spawn((cx) => this.loadLogoIndex(cx));
    cx.spawn((cx) => this.loadKnown(cx));
    cx.timer.every(30000, (cx) => cx.notify());
  }

  async loadLogoIndex(cx) {
    const h = home().replace(/\\/g, "/").replace(/\/+$/, "");
    const candidates = [
      `${h}/AppData/Roaming/dev.gitmoire.app/repo-logos.json`,
      `${h}/Library/Application Support/dev.gitmoire.app/repo-logos.json`,
      `${h}/.config/dev.gitmoire.app/repo-logos.json`,
    ];
    for (const path of candidates) {
      let text = null;
      try { text = await readTextFile(path); } catch { text = null; }
      if (!text) continue;
      try { this.logoIndex = JSON.parse(text).logos ?? {}; } catch { continue; }
      cx.notify();
      return;
    }
  }

  async loadKnown(cx) {
    try {
      this.known = await knownAgents();
    } catch {
      this.known = [];
    }
    cx.notify();
  }

  logoFor(repoPath) {
    if (!repoPath || !this.logoIndex) return null;
    const key = normalizeRepoKey(repoPath);
    const found = this.logoIndex[key] ?? this.logoIndex[key.replace(/\/(?:\.git|\.bare)$/, "")] ?? null;
    if (!found) return null;
    const h = home().replace(/\\/g, "/").replace(/\/+$/, ""); const n = found.replace(/\\/g, "/"); return n.startsWith(h + "/") ? n.slice(h.length + 1) : found;
  }

  rootFor(cwd, cx) {
    if (!cwd) return null;
    if (this.repoRoots.has(cwd)) return this.repoRoots.get(cwd);
    this.repoRoots.set(cwd, null);
    cx.spawn(async (cx) => {
      let root = null;
      try {
        const result = await exec("git", ["rev-parse", "--show-toplevel"], { cwd });
        if (result && result.code === 0) root = result.stdout.trim();
      } catch { root = null; }
      this.repoRoots.set(cwd, root);
      cx.notify();
    });
    return null;
  }

  tree(all, addr, depth = 0) {
    return all
      .filter((k) => k.parent === addr && k.state === "live")
      .flatMap((k) => [{ t: k, depth }, ...this.tree(all, k.address, depth + 1)]);
  }

  kidStatus(k, listed) {
    if (listed.has(k.address)) return listed.get(k.address);
    if (k.status === "error") return "blocked";
    return k.status === "done" ? "idle" : k.status;
  }

  track(list, now, tabs, cx) {
    const paneById = new Map(panes().map((p) => [p.pane, p]));
    const present = new Set();
    for (const a of list) {
      present.add(a.address);
      const s = a.status === "done" ? "idle" : a.status;
      const prev = this.changed.get(a.address);
      if (prev?.s !== s) this.changed.set(a.address, { s, at: now });
      const cwd = paneById.get(a.pane)?.cwd ?? null;
      const root = this.rootFor(cwd, cx);
      const name = this.labelFor(a, tabs);
      const existing = this.seen.get(a.address);
      this.seen.set(a.address, {
        name,
        programKey: a.program?.key ?? "",
        programName: a.program?.name ?? "",
        cwd,
        repoPath: root ?? existing?.repoPath ?? null,
      });
    }
    let changed = false;
    for (const [address, entry] of [...this.seen]) {
      if (present.has(address)) continue;
      this.seen.delete(address);
      if (!entry.repoPath) continue;
      const key = `${entry.programKey}|${normalizeRepoKey(entry.repoPath)}|${entry.name}`;
      this.previous = [{ key, name: entry.name, programKey: entry.programKey, programName: entry.programName, repoPath: entry.repoPath, closedAt: now },
        ...this.previous.filter((p) => p.key !== key)].slice(0, 24);
      changed = true;
    }
    if (changed) setShared("gitmoire-agents.previous", JSON.stringify(this.previous));
  }

  avatar(t, seed, status, size = 22, hint = null) {
    return div().size(size).flex_none().rounded(size / 2).overflow_hidden()
      .border(2).border_color(statusColor(t, status)).bg((STATUS_HEX[status] ?? FAINT) + "26")
      .flex().items_center().justify_center()
      .child(svg(avatarFile(seed, hint)).size(size).flex_none());
  }

  logoBadge(repoPath, size = 16) {
    const logo = this.logoFor(repoPath);
    if (!logo) return null;
    return image(logo).w(size).h(size).flex_none();
  }

  statusMark(t, status, compact = false) {
    if (status === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).mx(1).flex_none().text_color(statusColor(t, status)).spin(900);
    if (status === "blocked") {
      return compact
        ? div().size(14).flex_none().rounded(4).bg(DANGER + "26").text_size(10.5).font_bold().text_color(DANGER).flex().items_center().justify_center().child("!")
        : div().flex_none().px(6).h(18).rounded(5).bg(DANGER + "26").text_size(10.5).font_semibold().text_color(DANGER).flex().items_center().child("Needs you");
    }
    if (status === "idle") return div().size(7).mx(3).flex_none().rounded(4).border(1.5).border_color(FAINT);
    return div().size(7).mx(3).flex_none().rounded(4).bg(status === "done" ? WARNING : FAINT + "00");
  }

  labelFor(a, tabs) {
    const tab = tabs.get(a.tab);
    const live = clean(a.title);
    const prog = a.program?.name;
    const path = /^[~/]|^[A-Za-z]:\\/.test((a.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
    const telling = live && live !== a.address && live !== prog && !path && !live.includes("@");
    if (tab?.named) return tab.name;
    if (telling) return live;
    return a.space_name || prog || a.address;
  }

  previousRows(t, currentRoot, now) {
    const key = "previous";
    const currentKey = currentRoot ? normalizeRepoKey(currentRoot) : null;
    const entries = this.previous
      .filter((p) => !currentKey || normalizeRepoKey(p.repoPath) === currentKey)
      .slice(0, 6);
    if (!entries.length) return [];
    const open = !this.folded.has(key);
    const rows = [this.sectionHeader(key, "Previous", entries.length, null, t, open, now)];
    if (!open) return rows;
    for (const entry of entries) {
      rows.push(h_flex().id(`gm-prev-${entry.key}`).h(30).flex_none().items_center().gap(8).rounded(8).pl(8).pr(8).mx(4).cursor_pointer()
        .hover((el) => el.bg(t.raised + "99"))
        .on_click((_e, cx) => {
          cx.spawn(async (cx) => {
            const known = this.known ?? (await knownAgents().catch(() => []));
            const match = known.find((k) => k.installed && (k.key === entry.programKey || k.name === entry.programName));
            run("tab.new", { folder: entry.repoPath, ...(match ? { argv: match.run } : {}) });
            cx.notify();
          });
        })
        .child(this.avatar(t, entry.key, "idle", 20, { key: entry.programKey, app: entry.programName }))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(t.muted).child(entry.name))
        .when(Boolean(this.logoBadge(entry.repoPath)), (el) => el.child(this.logoBadge(entry.repoPath)))
        .child(div().flex_none().text_size(11).text_color(FAINT).child(duration(now - entry.closedAt))));
    }
    return rows;
  }

  installedRows(t, currentRoot, focusedCwd) {
    const key = "installed";
    const open = !this.folded.has(key);
    const known = this.known ?? [];
    const rows = [this.sectionHeader(key, "Installed", known.length, null, t, open, Date.now())];
    if (!open) return rows;
    if (this.known === null) {
      rows.push(div().px(12).py(4).text_size(11.5).text_color(FAINT).child("Checking installed agents…"));
      return rows;
    }
    if (!known.length) {
      rows.push(div().px(12).py(4).text_size(11.5).text_color(FAINT).child("No startable agents found."));
      return rows;
    }
    for (const agent of known) {
      const usable = Boolean(agent.installed && agent.run?.length);
      rows.push(h_flex().id(`gm-inst-${agent.key}`).h(30).flex_none().items_center().gap(8).rounded(8).pl(8).pr(8).mx(4)
        .when(usable, (el) => el.cursor_pointer().hover((el2) => el2.bg(t.raised + "99"))
          .on_click((_e, cx) => { run("tab.new", { folder: currentRoot ?? focusedCwd ?? undefined, argv: agent.run }); cx.notify(); }))
        .child(this.avatar(t, `installed:${agent.key}`, "idle", 20, { key: agent.key, app: agent.name }))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).text_color(usable ? t.foreground : FAINT).child(agent.name || agent.key))
        .when(usable, (el) => el.child(div().flex_none().text_size(13).text_color(FAINT).child("+")))
        .when(!usable, (el) => el.child(div().flex_none().text_size(10).text_color(FAINT).child("Not installed"))));
    }
    return rows;
  }

  sectionHeader(key, label, count, status, t, open, now) {
    void now;
    return h_flex().id(`gm-sec-${key}`).h(28).flex_none().items_center().gap(6).px(12).pt(6).cursor_pointer()
      .hover((el) => el.text_color(t.foreground))
      .on_click((_e, cx) => { open ? this.folded.add(key) : this.folded.delete(key); cx.notify(); })
      .child(svg(`mods/workspace-chrome/chevron-${open ? "down" : "right"}.svg`).size(11).flex_none().text_color(FAINT))
      .child(div().text_size(10).font_semibold().text_color(status ? statusColor(t, status) : t.muted).child(label.toUpperCase()))
      .child(div().text_size(10).text_color(FAINT).child(String(count)));
  }

  render(cx) {
    const t = theme();
    const collapsed = narrow();
    let list = agents();
    const listed = new Map(list.map((a) => [a.address, a.status]));
    const all = terminals();
    const now = Date.now();
    const shown = focused()?.agent;
    const tabs = new Map(spaces().flatMap((s) => s.tabs).map((tab) => [tab.id, tab]));
    this.track(list, now, tabs, cx);
    const tabCounts = new Map();
    for (const a of list) tabCounts.set(a.tab, (tabCounts.get(a.tab) ?? 0) + 1);

    const focusedCwd = focused()?.cwd ?? panes().find((p) => p.focused)?.cwd ?? null;
    const currentRoot = this.rootFor(focusedCwd, cx);

    const kidRank = (k) => {
      const s = this.kidStatus(k, listed);
      return RANK[s === "done" ? "idle" : s] ?? 0;
    };
    const urgency = new Map(list.map((a) => [a.address, Math.max(RANK[a.status] ?? 0, ...this.tree(all, a.address).map((s) => kidRank(s.t)))]));
    const rankOf = (a) => urgency.get(a.address) || RANK[a.status] || 1;
    list = [...list].sort((x, y) => rankOf(y) - rankOf(x) || (this.changed.get(y.address)?.at ?? 0) - (this.changed.get(x.address)?.at ?? 0) || (y.seq ?? 0) - (x.seq ?? 0));
    setAgentOrder(list.map((a) => a.address));

    const isFocused = (a) => a.focused || shown === a.address;

    const subRow = (s) => {
      const k = s.t;
      const st = this.kidStatus(k, listed);
      const on = k.address === shown;
      return h_flex()
        .id(`gm-sub-${k.address}`)
        .h(28).flex_none().items_center().gap(8).rounded(8)
        .pl(8 + s.depth * 14).pr(8)
        .when(on, (el) => el.bg(t.raised))
        .hover((el) => el.bg(t.raised + "99"))
        .on_click(() => (listed.has(k.address) ? run("pane.focus", { terminal: k.address }) : run("terminal.peek", { terminal: k.address })))
        .child(this.avatar(t, k.address, st, 18, { key: k.program?.key, app: k.app }))
        .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(on ? t.foreground : t.muted)
          .child(k.name || k.template || k.program?.name || k.address))
        .child(this.statusMark(t, st, true));
    };

    const row = (a) => {
      const focusedRow = isFocused(a);
      const name = this.labelFor(a, tabs);
      const tab = tabs.get(a.tab);
      const detail = tabCounts.get(a.tab) > 1 && tab?.named ? tab.name : null;
      const when = duration(now - (this.changed.get(a.address)?.at ?? 0));
      const entry = this.seen.get(a.address);
      const badge = entry?.repoPath ? this.logoBadge(entry.repoPath) : null;
      return h_flex()
        .id(`gm-ag-${a.address}`)
        .relative().h(34).flex_none().items_center().gap(8).rounded(8).pl(8).pr(8).mx(4)
        .when(focusedRow, (el) => el.bg(PRIMARY + "1a"))
        .hover((el) => el.bg(t.raised + "99"))
        .on_click(() => run("pane.focus", { pane: a.pane }))
        .when(focusedRow, (el) => el.child(div().absolute().left(0).top(7).w(3).h(20).rounded(2).bg(PRIMARY)))
        .child(this.avatar(t, a.address, a.status, 22, { key: a.program?.key, app: a.app }))
        .child(h_flex().flex_1().min_w(0).gap(5).items_center()
          .child(div().min_w(0).truncate().text_size(12.5).text_color(a.status === "idle" && !focusedRow ? t.muted : t.foreground).child(name))
          .when(Boolean(detail) && detail !== name, (el) => el.child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(FAINT).child(`· ${detail}`))))
        .when(Boolean(badge), (el) => el.child(badge))
        .when(Boolean(when), (el) => el.child(div().flex_none().text_size(11).text_color(FAINT).child(when)))
        .child(this.statusMark(t, a.status));
    };

    if (collapsed) {
      return v_flex().size_full().min_h(0).bg(t.chrome).font_family("JetBrains Mono")
        .child(v_flex().id("gm-ag-list").flex_1().min_h(0).py(4).items_center().gap(2).overflow_y_scrollbar()
          .children(list.map((a) => h_flex().id(`gm-ag-${a.address}`).h(28).flex_none().items_center().justify_center().rounded(8)
            .when(isFocused(a), (el) => el.bg(PRIMARY + "1a"))
            .hover((el) => el.bg(t.raised + "99"))
            .on_click(() => run("pane.focus", { pane: a.pane }))
            .child(this.avatar(t, a.address, a.status, 20, { key: a.program?.key, app: a.app })))))
        .child(h_flex().h(28).flex_none().items_center().justify_center()
          .child(div().id("gm-expand").text_size(13).text_color(t.muted).hover((s) => s.text_color(t.foreground)).on_click(toggleSidebar).child("»")));
    }

    const blocked = list.filter((a) => rankOf(a) === 4).length;
    const sections = SECTIONS.map((s) => ({ ...s, members: list.filter((a) => rankOf(a) === s.rank) })).filter((s) => s.members.length);
    const rows = [];
    for (const section of sections) {
      const open = !this.folded.has(section.status);
      rows.push(this.sectionHeader(section.status, section.label, section.members.length, section.status, t, open, now));
      if (open) {
        for (const a of section.members) {
          rows.push(row(a));
          for (const s of this.tree(all, a.address)) rows.push(subRow(s));
        }
      }
    }
    rows.push(...this.previousRows(t, currentRoot, now));
    rows.push(...this.installedRows(t, currentRoot, focusedCwd));

    return v_flex().size_full().min_h(0).bg(t.chrome).border_t(1).border_color(t.border).text_size(13).font_family("JetBrains Mono")
      .child(h_flex().h(36).flex_none().px(12).gap(7).items_center().border_b(1).border_color(t.border)
        .child(svg(icon("gitmoire")).size(14).flex_none().text_color(PRIMARY))
        .child(div().text_size(11).font_semibold().text_color(t.foreground).child("Agents"))
        .child(div().text_size(11).text_color(FAINT).child(String(list.length)))
        .child(div().flex_1())
        .when(blocked > 0, (el) => el.child(h_flex().flex_none().h(18).px(6).items_center().rounded(5).bg(DANGER + "26")
          .child(div().text_size(10.5).font_semibold().text_color(DANGER).child(`${blocked} needs you`)))))
      .when(list.length === 0, (el) => el.child(div().px(12).py(10).text_size(12).text_color(FAINT)
        .child("No agent status yet. Agents show up here when they report their status.")))
      .child(v_flex().id("gm-ag-list").flex_1().min_h(0).px(4).py(4).overflow_y_scrollbar().children(rows));
  }
}
