import { View, div, svg, image, PathBuilder } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list } from "gpui-base";
import { exec, watchFolder, theme, settings, props, focused, panes, spaces, notify, run, openOverlay, readTextFile, home, shared, setShared } from "herdr";
import { READ, STATUS, UNCOMMITTED, logArgs, parseLog, parseStatus, withUncommitted, refGroupsOf, fitGroups, avatarIndex, layoutLanes, menuFor, menuHeight, filesArgs, parseNameStatus, gitError } from "./git.js";
import { Menu } from "./menu.js";
import { Dialog } from "./dialog.js";

const PAGE = 300;
const ROW = 32, AVATAR = 20, NODE_INSET = 14.5, CORNER = 6, TAIL_H = 22;
const GUTTER_BASE = 18, GUTTER_GAP = 10;
const REF_W_FULL = 150, REF_W_PANEL = 92, AUTHOR_W = 112, HASH_W = 56, DATE_W_FULL = 72, DATE_W_PANEL = 58;
const MONO = "JetBrains Mono";
const PRIMARY = "#8b15f9", SUCCESS = "#21c45d", FAINT = "#656d7b";
// gitmoire's graph lane wheel (--graph-0..9), kept in both themes there and here.
const LANES = ["#8a26ed", "#0da2e7", "#21c45d", "#9560f0", "#ef4343", "#2ec2b3", "#fbbd23", "#d948ef", "#3c83f6", "#f76808"];
const icon = (name) => `mods/gitmoire-graph/icons/${name}.svg`;
const laneColor = (lane) => LANES[lane % LANES.length];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const normalizeRepoKey = (p) => (p ?? "").replace(/\\/g, "/").replace(/^\/\/\?\/+/, "").replace(/\/+$/, "").toLowerCase();
function logoIndexCandidates() {
  const h = home().replace(/\\/g, "/").replace(/\/+$/, "");
  return [
    `${h}/AppData/Roaming/dev.gitmoire.app/repo-logos.json`,
    `${h}/Library/Application Support/dev.gitmoire.app/repo-logos.json`,
    `${h}/.config/dev.gitmoire.app/repo-logos.json`,
  ];
}
const isRefChange = (p) => /\/(HEAD|packed-refs)$|\/refs\/|\/index$/.test(p);

function laneWidthFor(maxLane, budget) {
  const fit = Math.floor((budget - GUTTER_BASE) / (maxLane + 1));
  return Math.max(8, Math.min(20, fit));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad2 = (n) => String(n).padStart(2, "0");

function ago(seconds) {
  if (seconds === null || seconds === undefined) return "*";
  const s = Date.now() / 1000 - seconds;
  if (s < 60) return "now";
  if (s < 3600) return `${Math.round(s / 60)}m`;
  if (s < 86400) return `${Math.round(s / 3600)}h`;
  if (s < 86400 * 30) return `${Math.round(s / 86400)}d`;
  const d = new Date(seconds * 1000);
  return d.getFullYear() === new Date().getFullYear() ? `${MONTHS[d.getMonth()]} ${d.getDate()}` : `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function stamp(seconds) {
  if (seconds === null || seconds === undefined) return "";
  const d = new Date(seconds * 1000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function location(folder) {
  if (folder) return { cwd: folder, on: null };
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find((p) => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on };
}

export class GitmoireGraph {
  init(cx) {
    this.folder = props()?.folder ?? null;
    this.density = props()?.density === "full" ? "full" : "panel";
    this.listId = `gitmoire-graph-rows-${Math.random().toString(36).slice(2)}`;
    this.all = true;
    this.state = "loading";
    this.error = null;
    this.root = null;
    this.on = null;
    this.current = null;
    this.head = null;
    this.commits = [];
    this.rows = [];
    this.laneCount = 1;
    this.groups = new Map();
    this.selected = null;
    this.selectedFiles = null;
    this.dirty = 0;
    this.hasMore = false;
    this.limit = PAGE;
    this.loading = null;
    this.contextKey = null;
    this.watchSeq = 0;
    this.logoIndex = null;
    this.drag = null;
    try {
      const saved = JSON.parse(shared("gitmoire-graph.cols") ?? "{}");
      this.colRefs = typeof saved.refs === "number" ? saved.refs : null;
      this.colGraph = typeof saved.graph === "number" ? saved.graph : null;
    } catch {
      this.colRefs = null;
      this.colGraph = null;
    }
    this.handle = cx.focus_handle();
    cx.spawn((cx) => this.loadLogoIndex(cx));
    this.refresh(cx);
    cx.timer.every(15000, (cx) => this.refresh(cx, false));
  }

  async loadLogoIndex(cx) {
    for (const path of logoIndexCandidates()) {
      let text = null;
      try { text = await readTextFile(path); } catch { text = null; }
      if (!text) continue;
      try {
        this.logoIndex = JSON.parse(text).logos ?? {};
      } catch {
        continue;
      }
      cx.notify();
      return;
    }
  }

  logoFor(repoPath) {
    if (!repoPath || !this.logoIndex) return null;
    const key = normalizeRepoKey(repoPath);
    const found = this.logoIndex[key] ?? this.logoIndex[key.replace(/\/(?:\.git|\.bare)$/, "")] ?? null;
    if (!found) return null;
    const h = home().replace(/\\/g, "/").replace(/\/+$/, ""); const n = found.replace(/\\/g, "/"); return n.startsWith(h + "/") ? n.slice(h.length + 1) : found;
  }

  saveCols() {
    setShared("gitmoire-graph.cols", JSON.stringify({ refs: this.colRefs, graph: this.colGraph }));
  }

  startDrag(kind, e, cx) {
    if (e.click_count >= 2) {
      if (kind === "refs") this.colRefs = null;
      else this.colGraph = null;
      this.saveCols();
      cx.notify();
      return;
    }
    cx.stop_propagation();
    this.drag = { kind, x: e.position.x, from: kind === "refs" ? this.refW() : this.geometry().gutterW };
  }

  moveDrag(e, cx) {
    const d = this.drag;
    if (!d) return;
    const dx = (e.position.x - d.x) / this.unit();
    if (d.kind === "refs") this.colRefs = clamp(d.from + dx, 64, 300);
    else this.colGraph = clamp(d.from + dx, 40, 320);
    cx.notify();
  }

  endDrag(cx) {
    if (!this.drag) return;
    this.drag = null;
    this.saveCols();
    cx.notify();
  }

  key() {
    const { cwd, on } = location(this.folder);
    return JSON.stringify([cwd, on, this.all]);
  }

  unit() { return settings()?.zoom ?? 1; }
  rowH() { return ROW / this.unit(); }
  refW() {
    if (this.colRefs != null) return clamp(this.colRefs, 64, 300);
    return this.density === "full" ? REF_W_FULL : REF_W_PANEL;
  }
  dateW() { return this.density === "full" ? DATE_W_FULL : DATE_W_PANEL; }

  geometry() {
    const maxLane = Math.max(0, this.laneCount - 1);
    if (this.colGraph != null) {
      const gutterW = clamp(this.colGraph, 40, 320);
      const laneW = Math.max(6, Math.min(20, Math.floor((gutterW - GUTTER_BASE) / (maxLane + 1))));
      return { laneW, gutterW };
    }
    // Panel density caps the gutter so the message keeps room in 420px;
    // gitmoire's full graph caps its gutter at 190 and pans instead.
    const budget = this.density === "full" ? 190 : 124;
    const laneW = laneWidthFor(maxLane, budget);
    return { laneW, gutterW: GUTTER_BASE + (maxLane + 1) * laneW };
  }

  identPath(commit) {
    return `mods/gitmoire-graph/icons/idents/i${avatarIndex(commit.email, commit.author)}.svg`;
  }

  refresh(cx, full = true) {
    const { cwd, on } = location(this.folder);
    const context = this.key();
    if (this.loading?.key === context) return;
    if (!cwd) { this.state = "nofolder"; this.contextKey = context; cx.notify(); return; }
    const id = (this.loadSeq = (this.loadSeq ?? 0) + 1);
    this.loading = { key: context, id };
    this.contextKey = context;
    const stale = () => this.loadSeq !== id || this.key() !== context;
    cx.spawn(async (cx) => {
      try {
        const git = (args) => exec("git", [...READ, ...args], { cwd, on });
        const [top, log, head, current, status] = await Promise.all([
          exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }),
          git(logArgs({ all: this.all, limit: this.limit + 1 })),
          git(["rev-parse", "--verify", "-q", "HEAD"]),
          git(["symbolic-ref", "-q", "--short", "HEAD"]),
          git(STATUS),
        ]);
        if (stale()) return;
        if (top.code !== 0) {
          this.state = "norepo"; this.root = null; this.commits = []; this.rows = [];
          cx.notify();
          return;
        }
        if (log.code !== 0 && head.code === 0) throw new Error(log.stderr.trim());
        const base = log.code === 0 ? parseLog(log.stdout) : [];
        const files = status.code === 0 ? parseStatus(status.stdout) : [];
        this.root = top.stdout.trim();
        this.on = on;
        this.head = head.code === 0 ? head.stdout.trim() : null;
        this.current = current.code === 0 ? current.stdout.trim() : null;
        this.dirty = files.length;
        this.hasMore = base.length > this.limit;
        this.commits = withUncommitted(base.slice(0, this.limit), files.length, this.head);
        if (this.selected !== null && !this.commits.some((c) => c.hash === this.selected)) {
          this.selected = null;
          this.selectedFiles = null;
        }
        this.buildGroups();
        const { rows, width } = layoutLanes(this.commits);
        this.rows = rows;
        this.laneCount = width;
        this.state = this.commits.length ? "ready" : "empty";
        this.error = null;
        this.watch(this.root, on, cx);
        cx.notify();
      } catch (e) {
        if (stale()) return;
        this.state = "error";
        this.error = String(e?.message ?? e);
        cx.notify();
      } finally {
        if (!stale()) this.loading = null;
      }
    });
  }

  buildGroups() {
    this.groups = new Map();
    for (const commit of this.commits) this.groups.set(commit.hash, refGroupsOf(commit, this.current));
  }

  watch(root, on, cx) {
    const seq = ++this.watchSeq;
    cx.spawn(async (cx) => {
      while (seq === this.watchSeq) {
        let paths;
        try {
          paths = await watchFolder(`${root}/.git`);
        } catch {
          return;
        }
        if (seq !== this.watchSeq) return;
        const changed = paths.map((p) => p.replace(/\\/g, "/"));
        if (changed.some(isRefChange)) this.refresh(cx, false);
      }
    });
  }

  loadMore(cx) {
    if (!this.hasMore || this.loading) return;
    this.limit += PAGE;
    this.refresh(cx, true);
  }

  async loadFiles(commit, cx) {
    if (commit.uncommitted) { this.selectedFiles = null; cx.notify(); return; }
    try {
      const result = await exec("git", [...READ, ...filesArgs(commit)], { cwd: this.root, on: this.on });
      this.selectedFiles = result.code === 0 ? parseNameStatus(result.stdout) : [];
    } catch {
      this.selectedFiles = [];
    }
    cx.notify();
  }

  clicked(key, cx) {
    const commit = this.commits.find((c) => c.hash === key);
    if (!commit) {
      if (key === "more") this.loadMore(cx);
      return;
    }
    this.selected = commit.hash;
    this.selectedFiles = null;
    void this.loadFiles(commit, cx);
    cx.notify();
  }

  contextMenu(key, e, cx) {
    cx.stop_propagation();
    const commit = this.commits.find((c) => c.hash === key);
    if (!commit || !this.root) return;
    const target = commit.uncommitted ? { kind: "uncommitted" } : { kind: "commit", commit };
    const ctx = { root: this.root, current: this.current, head: this.head };
    const items = menuFor(target, ctx);
    openOverlay({ mod: "gitmoire-graph", kind: "popup", at: "pointer", width: 240, height: menuHeight(items), props: { role: "menu", target, ctx } });
  }

  fetchRemotes(cx) {
    if (!this.root || this.fetching) return;
    this.fetching = true;
    cx.spawn(async (cx) => {
      try {
        const result = await exec("git", ["fetch", "--all"], { cwd: this.root, on: this.on });
        if (result.code === 0) notify({ title: "Fetched", body: this.root, level: "success", timeout: 2500 });
        else notify({ title: "Fetch failed", body: gitError(result), level: "error" });
      } catch (err) {
        notify({ title: "Fetch failed", body: String(err?.message ?? err), level: "error" });
      } finally {
        this.fetching = false;
        this.refresh(cx, false);
        cx.notify();
      }
    });
    cx.notify();
  }

  graphCell(row, commit, t, laneW, gutterW) {
    const rh = this.rowH(), cy = rh / 2;
    const x = (lane) => NODE_INSET + lane * laneW;
    const nx = Math.min(x(row.lane), Math.max(NODE_INSET, gutterW - NODE_INSET));
    const laneHex = commit.uncommitted ? PRIMARY : laneColor(row.lane);
    const paths = new Map();
    const addPath = (key, color, build) => {
      const existing = paths.get(key);
      if (existing) existing.p = build(existing.p);
      else paths.set(key, { p: build(null), color });
    };
    // Lane colour band behind the node (gitmoire's graph tail, full density).
    const tailKey = `tail-${laneHex}`;
    if (this.density === "full" && !commit.uncommitted) {
      addPath(tailKey, laneHex + "24", (p) => (p ?? PathBuilder.stroke(TAIL_H * 0.82)).move_to(nx, cy).line_to(gutterW + GUTTER_GAP, cy));
    }
    // Connector from the refs column into the node, at 45% lane colour.
    if ((this.groups.get(commit.hash) ?? []).length > 0) {
      addPath(`conn-${laneHex}`, laneHex + "73", (p) => (p ?? PathBuilder.stroke(1)).move_to(0, cy).line_to(nx, cy));
    }
    for (const [a, ya, b, yb, c, dashed] of row.segments) {
      const color = dashed ? FAINT : laneColor(c);
      const key = `${color}${dashed ? "-" : ""}`;
      const make = (p) => {
        const base = p ?? (dashed ? PathBuilder.stroke(2).dash_array([3, 3]) : PathBuilder.stroke(2));
        if (a === b) return base.move_to(x(a), ya * rh).line_to(x(b), yb * rh);
        if (ya === 0 && yb === 0.5) {
          const r = Math.min(CORNER, Math.abs(x(b) - x(a)), cy);
          return base.move_to(x(a), 0).line_to(x(a), cy - r).curve_to(x(b), cy, x(a), cy);
        }
        if (ya === 0.5 && yb === 1) {
          const dir = Math.sign(x(b) - x(a)) || 1;
          const r = Math.min(CORNER, Math.abs(x(b) - x(a)), rh - cy);
          return base.move_to(x(a), cy).line_to(x(a) + dir * r, cy).curve_to(x(b), cy + r, x(b), cy).line_to(x(b), rh);
        }
        const mid = ((ya + yb) / 2) * rh;
        return base.move_to(x(a), ya * rh).cubic_bezier_to(x(b), yb * rh, x(a), mid, x(b), mid);
      };
      const existing = paths.get(key);
      if (existing) existing.p = make(existing.p);
      else paths.set(key, { p: make(null), color });
    }
    let node;
    if (commit.uncommitted) {
      node = div().absolute().left(nx - 5.5).top(cy - 5.5).size(11).rounded(6).border(2).border_color(PRIMARY).bg(t.surface)
        .flex().items_center().justify_center()
        .child(svg(icon("pencil")).size(7).flex_none().text_color(PRIMARY));
    } else if (commit.parents.length > 1) {
      node = div().absolute().left(nx - 4.5).top(cy - 4.5).size(9).rounded(5).border(2).border_color(laneHex).bg(t.surface);
    } else {
      node = div().absolute().left(nx - AVATAR / 2).top(cy - AVATAR / 2).size(AVATAR).rounded(10).overflow_hidden()
        .border(2).border_color(laneHex).bg(t.surface)
        .flex().items_center().justify_center()
        .child(svg(this.identPath(commit)).size(AVATAR).flex_none());
    }
    return div().relative().flex_none().w(gutterW + GUTTER_GAP).h(rh).overflow_hidden()
      .children([...paths.values()].map(({ p, color }) => window.paint_path(p.build(), color).absolute().top(0).left(0).size_full()))
      .child(node);
  }

  chip(group, laneHex, t) {
    let bg, border, fg, icons = [];
    if (group.head) {
      bg = SUCCESS; border = SUCCESS; fg = t.background; icons = ["check"];
    } else if (group.tag || group.detached) {
      bg = PRIMARY + "26"; border = PRIMARY + "4d"; fg = PRIMARY; icons = group.tag ? ["tag"] : [];
    } else {
      bg = laneHex + "26"; border = laneHex + "73"; fg = laneHex;
      if (group.local) icons.push("monitor");
      if (group.remote) icons.push("cloud");
    }
    const inner = this.refW() - 8 - 16 - icons.length * 14 - 4;
    const maxChars = Math.max(3, Math.floor(inner / 6.4));
    const text = group.label.length > maxChars ? group.label.slice(0, maxChars - 1) + "…" : group.label;
    return h_flex().flex_none().h(20).px(8).gap(4).items_center().rounded(10).border_1().border_color(border).bg(bg).overflow_hidden()
      .children(icons.map((name) => svg(icon(name)).size(10).flex_none().text_color(fg)))
      .child(div().flex_none().text_size(11).text_color(fg).when(group.head, (e) => e.font_semibold()).child(text));
  }

  refCell(commit, laneHex, t) {
    const refW = this.refW();
    const groups = this.groups.get(commit.hash) ?? [];
    if (!groups.length) return div().w(refW).flex_none().h_full();
    const { shown, hidden } = fitGroups(groups, refW - 8);
    return h_flex().w(refW).flex_none().h_full().items_center().gap(4).overflow_hidden()
      .children(shown.map((g) => this.chip(g, laneHex, t)))
      .when(hidden > 0, (e) => e.child(h_flex().flex_none().h(20).px(8).items_center().rounded(10).border_1().border_color(t.border).bg(t.raised)
        .child(div().text_size(11).text_color(t.muted).child(`+${hidden}`))))
      .child(div().flex_1().min_w(4).h(1).bg(laneHex + "73"));
  }

  row(i, t, geo) {
    const commit = this.commits[i], row = this.rows[i];
    const laneHex = commit.uncommitted ? PRIMARY : laneColor(row.lane);
    const selected = this.selected === commit.hash;
    const merge = commit.parents.length > 1;
    const groups = this.groups.get(commit.hash) ?? [];
    const emptySubject = !commit.uncommitted && !commit.subject.trim();
    const subjectFg = commit.uncommitted ? PRIMARY : emptySubject ? FAINT : merge && !selected ? t.muted : t.foreground;
    const isFull = this.density === "full";
    return h_flex().id(`gm-${commit.hash}`).relative().w_full().h(this.rowH()).flex_none().items_center().gap(8).pl(4).pr(16).overflow_hidden()
      .when(selected, (e) => e.bg(PRIMARY + "1a"))
      .hover((s) => s.bg(t.raised + "99"))
      .when(selected, (e) => e.child(div().absolute().left(0).top(0).w(3).h(this.rowH()).bg(PRIMARY)))
      .child(this.refCell(commit, laneHex, t))
      .child(this.graphCell(row, commit, t, geo.laneW, geo.gutterW))
      .when(commit.head && groups.length === 0 && !commit.uncommitted, (e) => e.child(h_flex().flex_none().h(20).px(8).items_center().rounded(10).border_1().border_color(PRIMARY + "4d").bg(PRIMARY + "26")
        .child(div().text_size(11).font_medium().text_color(PRIMARY).child("HEAD"))))
      .when(merge && !commit.uncommitted, (e) => e.child(svg(icon("git-merge")).size(14).flex_none().text_color(FAINT)))
      .when(commit.uncommitted, (e) => e.child(svg(icon("pencil")).size(12).flex_none().text_color(PRIMARY)))
      .child(div().flex_1().min_w(0).truncate().text_color(subjectFg)
        .when(commit.head, (e) => e.font_medium())
        .when(emptySubject, (e) => e.italic())
        .child(emptySubject ? "(no message)" : commit.subject))
      .when(isFull && !commit.uncommitted, (e) => e.child(div().w(AUTHOR_W).flex_none().truncate().text_size(11).text_color(t.muted).child(commit.author)))
      .when(isFull && !commit.uncommitted, (e) => e.child(div().w(HASH_W).flex_none().text_right().truncate().text_size(11).font_family(MONO).text_color(FAINT).child(commit.hash.slice(0, 7))))
      .child(div().w(this.dateW()).flex_none().text_right().truncate().text_size(11).text_color(FAINT).child(commit.uncommitted ? "*" : ago(commit.time)));
  }

  textButton(id, text, action, t, active = false) {
    return h_flex().id(id).h(28).px(10).gap(5).flex_none().items_center().rounded(7).border_1().cursor_pointer()
      .border_color(active ? PRIMARY + "66" : t.border)
      .text_color(active ? PRIMARY : t.muted).when(active, (e) => e.bg(PRIMARY + "1a"))
      .hover((s) => s.bg(t.raised).text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action)
      .child(text);
  }

  iconButton(id, name, action, t) {
    return h_flex().id(id).w(28).h(28).flex_none().items_center().justify_center().rounded(7).cursor_pointer()
      .text_color(t.muted).hover((s) => s.bg(t.raised + "99").text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action)
      .child(svg(icon(name)).size(14).flex_none());
  }

  segButton(id, text, active, action, t) {
    return h_flex().id(id).h(24).px(9).flex_none().items_center().rounded(12).cursor_pointer()
      .text_color(active ? t.foreground : t.muted).when(active, (e) => e.bg(t.raised))
      .hover((s) => s.text_color(t.foreground))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action)
      .child(div().text_size(11.5).when(active, (e) => e.font_medium()).child(text));
  }

  openButton(t) {
    const isFull = this.density === "full";
    return h_flex().id("gm-open-gitmoire").flex_none().h(28).gap(6).items_center().justify_center().rounded(7).bg(PRIMARY).text_color("#ffffff").cursor_pointer()
      .when(isFull, (e) => e.px(10))
      .when(!isFull, (e) => e.w(28))
      .hover((s) => s.bg("#9a2bff"))
      .tooltip("Open in gitmoire")
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => this.openInGitmoire(cx))
      .child(svg(icon("gitmoire")).size(14).flex_none().text_color("#ffffff"))
      .when(isFull, (e) => e.child(div().text_size(12).font_semibold().child("Open in gitmoire")));
  }

  header(t) {
    const isFull = this.density === "full";
    const where = this.current ?? (this.head ? `detached ${this.head.slice(0, 8)}` : null);
    const repoName = this.root ? this.root.split(/[\\/]/).filter(Boolean).pop() : "gitmoire graph";
    const logo = this.logoFor(this.root);
    return h_flex().h(44).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border).bg(t.surface)
      .when(Boolean(logo), (e) => e.child(image(logo).w(18).h(18).flex_none()))
      .when(!logo, (e) => e.child(svg(icon("gitmoire")).size(18).flex_none().text_color(PRIMARY)))
      .child(div().flex_none().text_size(13).font_semibold().child(repoName))
      .when(Boolean(where), (e) => e.child(h_flex().h(22).px(8).min_w(0).flex_none().items_center().gap(5).rounded(11).border_1().border_color(PRIMARY + "66").bg(PRIMARY + "1a")
        .child(svg(icon("monitor")).size(11).flex_none().text_color(PRIMARY))
        .child(div().min_w(0).truncate().text_size(11.5).font_medium().text_color(PRIMARY).child(where))))
      .child(div().flex_1().min_w(0))
      .when(Boolean(this.root), (e) => e.child(this.openButton(t)))
      .when(isFull, (e) => e.child(div().flex_none().text_size(11).text_color(FAINT).child(`${this.commits.length.toLocaleString()}${this.hasMore ? "+" : ""} commits`)))
      .child(h_flex().p(2).gap(2).rounded(14).bg(t.background).border_1().border_color(t.border)
        .child(this.segButton("gm-all", isFull ? "All branches" : "All", this.all, (_e, cx) => { if (!this.all) { this.all = true; this.refresh(cx); } cx.notify(); }, t))
        .child(this.segButton("gm-current", "Current", !this.all, (_e, cx) => { if (this.all) { this.all = false; this.refresh(cx); } cx.notify(); }, t)))
      .when(Boolean(this.root) && isFull, (e) => e.child(this.textButton("gm-fetch", this.fetching ? "Fetching…" : "Fetch", (_e, cx) => this.fetchRemotes(cx), t, Boolean(this.fetching))))
      .when(Boolean(this.root) && !isFull, (e) => e.child(this.iconButton("gm-fetch", "download", (_e, cx) => this.fetchRemotes(cx), t)))
      .when(isFull, (e) => e.child(this.textButton("gm-refresh", "Refresh", (_e, cx) => this.refresh(cx), t)))
      .when(!isFull, (e) => e.child(this.iconButton("gm-refresh", "refresh", (_e, cx) => this.refresh(cx), t)));
  }

  dragHandle(kind, left, t) {
    return div().id(`gm-drag-${kind}`).absolute().left(left).top(0).w(9).h(24).flex().justify_center().cursor_col_resize()
      .on_mouse_down("left", (e, cx) => this.startDrag(kind, e, cx))
      .child(div().w(1).h_full().when(this.drag?.kind === kind, (e) => e.bg(PRIMARY)))
      .hover((s) => s.bg(t.border));
  }

  columnHeader(t, geo) {
    const isFull = this.density === "full";
    const label = (text, width) => div().w(width).flex_none().truncate().text_size(10).font_semibold().text_color(FAINT).child(text.toUpperCase());
    const refsLeft = 4 + this.refW() + 8;
    const graphLeft = refsLeft + geo.gutterW + GUTTER_GAP + 8;
    return h_flex().relative().h(24).flex_none().items_center().gap(8).pl(4).pr(16).border_b(1).border_color(t.border).bg(t.surface)
      .child(label("Branch/tag", this.refW()))
      .child(label("Graph", geo.gutterW + GUTTER_GAP))
      .child(div().flex_1().min_w(0).truncate().text_size(10).font_semibold().text_color(FAINT).child("MESSAGE"))
      .when(isFull, (e) => e.child(label("Author", AUTHOR_W)))
      .when(isFull, (e) => e.child(div().w(HASH_W).flex_none().text_right().truncate().text_size(10).font_semibold().text_color(FAINT).child("HASH")))
      .child(div().w(this.dateW()).flex_none().text_right().truncate().text_size(10).font_semibold().text_color(FAINT).child("DATE"))
      .child(this.dragHandle("refs", refsLeft - 4, t))
      .child(this.dragHandle("graph", graphLeft - 4, t));
  }

  list(t) {
    const geo = this.geometry();
    const count = this.commits.length + (this.hasMore ? 1 : 0);
    return div().flex_1().min_h(0).relative()
      .child(div().absolute().inset_0().flex().items_center().justify_center().overflow_hidden()
        .child(svg(icon("gitmoire")).size(340).flex_none().text_color(PRIMARY + "0e")))
      .child(v_virtual_list(this.listId, count, this.rowH(), (i) => this.commits[i]?.hash ?? "more",
        (range) => Array.from({ length: range.end - range.start }, (_x, k) => range.start + k).map((i) => i < this.commits.length
          ? this.row(i, t, geo)
          : div().id("gm-more").h(this.rowH()).flex_none().px(14).flex().items_center().text_color(PRIMARY).hover((s) => s.bg(t.raised + "99"))
            .child(this.loading ? "Loading more commits." : `Load ${PAGE} more commits`)))
        .on_item_click((key, cx) => this.clicked(key, cx))
        .on_item_secondary_click((key, e, cx) => this.contextMenu(key, e, cx))
        .size_full())
      .child(Scrollbar.vertical(this.listId).viewport_from_layout().absolute().inset_0());
  }

  footer(t) {
    const index = this.commits.findIndex((c) => c.hash === this.selected);
    const commit = index >= 0 ? this.commits[index] : null;
    if (!commit) return null;
    if (commit.uncommitted) {
      return h_flex().flex_none().px(12).py(8).gap(8).items_center().border_t(1).border_color(t.border).bg(t.surface)
        .child(svg(icon("pencil")).size(13).flex_none().text_color(PRIMARY))
        .child(div().flex_1().min_w(0).truncate().text_size(12).font_medium().text_color(PRIMARY).child(commit.subject))
        .child(this.textButton("gm-show-changes", "Show Changes panel", (_e, cx) => {
          try { run("layout.select", { stack: "panel-body", child: "changes" }); run("layout.show", { id: "panel" }); } catch { /* panel ids belong to the gitmoire layout */ }
          cx.notify();
        }, t));
    }
    const laneHex = laneColor(this.rows[index]?.lane ?? 0);
    const files = this.selectedFiles;
    const fileText = files === null ? "Loading changed files…" : files.length === 0 ? "No files changed against its first parent." : files.slice(0, 4).map((f) => `${f.status} ${f.path}`).join(", ") + (files.length > 4 ? `, +${files.length - 4} more` : "");
    return h_flex().flex_none().px(12).py(8).gap(10).items_center().border_t(1).border_color(t.border).bg(t.surface)
      .child(div().size(28).flex_none().rounded(14).overflow_hidden().border(2).border_color(laneHex).bg(t.surface)
        .flex().items_center().justify_center()
        .child(svg(this.identPath(commit)).size(28).flex_none()))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_size(12.5).font_semibold().child(commit.subject || "(no message)"))
        .child(div().truncate().text_size(11.5).text_color(t.muted).child(`${commit.hash.slice(0, 8)} · ${commit.author} <${commit.email}> · ${stamp(commit.time)}`))
        .child(div().truncate().text_size(11.5).text_color(FAINT).child(fileText)))
      .child(this.textButton("gm-copy-hash", "Copy hash", (_e, cx) => { cx.write_to_clipboard(commit.hash); notify({ title: "Copied", body: commit.hash, level: "success", timeout: 2000 }); }, t));
  }

  openInGitmoire(cx) {
    if (!this.root) return;
    const root = this.root;
    cx.spawn(async () => {
      const tryOpen = async (program) => {
        try {
          const result = await exec(program, ["open", root]);
          return Boolean(result) && result.code === 0;
        } catch {
          return false;
        }
      };
      if (!(await tryOpen("gitmo")) && !(await tryOpen("gitmoire"))) {
        notify({ title: "Could not open gitmoire", body: "Is the gitmo CLI on PATH?", level: "error" });
      }
    });
  }

  stateView(t) {
    const text = {
      loading: "Reading the repository…",
      norepo: "The focused terminal is not in a git repository.",
      nofolder: "No folder is focused.",
      empty: "No commits yet.",
      error: `Could not read the history: ${this.error ?? ""}`,
    }[this.state] ?? "";
    return v_flex().flex_1().min_h(0).items_center().justify_center().gap(10).px(16)
      .child(svg(icon("gitmoire")).size(72).flex_none().text_color(PRIMARY + "33"))
      .child(div().text_size(12).text_color(this.state === "error" ? "#ef4343" : t.muted).child(text));
  }

  render(cx) {
    if (this.key() !== this.contextKey && !this.loading) this.refresh(cx, false);
    const t = theme();
    const ready = this.state === "ready";
    return v_flex().id("gitmoire-graph").size_full().min_h(0).bg(t.background).text_color(t.foreground).font_family(MONO)
      .on_mouse_move((e, cx) => this.moveDrag(e, cx))
      .on_mouse_up("left", (_e, cx) => this.endDrag(cx))
      .on_hover((hovered, cx) => { if (!hovered) this.endDrag(cx); })
      .child(this.header(t))
      .when(ready, (e) => e.child(this.columnHeader(t, this.geometry())))
      .when(ready, (e) => e.child(this.list(t)))
      .when(!ready, (e) => e.child(this.stateView(t)))
      .when(ready, (e) => { const f = this.footer(t); return f ? e.child(f) : e; });
  }
}

export default class GitmoireGraphMod extends View {
  init(_props, cx) {
    const role = props()?.role;
    this.part = role === "menu" ? new Menu() : role === "dialog" ? new Dialog() : new GitmoireGraph();
    this.part.init(cx);
  }

  render(cx) { return this.part.render(cx); }
}
