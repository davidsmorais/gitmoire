export const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];
export const STATUS = ["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"];
export const UNCOMMITTED = "*";
const FORMAT = "%H%x00%P%x00%an%x00%ae%x00%at%x00%D%x00%s";
const objectId = (s) => typeof s === "string" && /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(s);
const refName = (s) => typeof s === "string" && s.length > 0 && !/^[-/]/.test(s)
  && !/[\x00-\x20\x7f~^:?*\[\\]/.test(s) && !s.includes("..") && !s.includes("@{")
  && s !== "@" && !s.endsWith(".") && s.split("/").every((p) => p && !p.startsWith(".") && !p.endsWith(".lock"));

function checkCommit(commit) {
  if (!objectId(commit?.hash) || !Array.isArray(commit.parents) || !commit.parents.every(objectId)) {
    throw new Error("Invalid commit identity");
  }
}

export function logArgs({ all, limit }) {
  const scope = all ? ["--branches", "--tags", "--remotes", "--ignore-missing", "HEAD"] : ["HEAD"];
  return ["log", "-z", ...scope, "--date-order", "--decorate=full", `-n${limit}`, `--format=${FORMAT}`];
}

export function parseRefs(text) {
  const refs = [];
  for (let name of text ? text.split(", ") : []) {
    const head = name.startsWith("HEAD -> ");
    if (head) name = name.slice(8);
    if (name === "HEAD") refs.push({ kind: "detached", name: "HEAD" });
    else if (name.startsWith("refs/heads/") && refName(name.slice(11))) refs.push({ kind: "branch", name: name.slice(11), head });
    else if (name.startsWith("tag: refs/tags/") && refName(name.slice(15))) refs.push({ kind: "tag", name: name.slice(15) });
    else if (name.startsWith("refs/remotes/") && !name.endsWith("/HEAD") && refName(name.slice(13))) refs.push({ kind: "remote", name: name.slice(13) });
  }
  return refs;
}

export function parseLog(text) {
  if (!text) return [];
  const fields = text.split("\0");
  if (fields.pop() !== "" || fields.length % 7 !== 0) throw new Error("Invalid history framing");
  const commits = [];
  for (let i = 0; i < fields.length; i += 7) {
    const [hash, parents, author, email, time, refs, subject] = fields.slice(i, i + 7);
    const parsed = parseRefs(refs);
    const commit = { hash, parents: parents ? parents.split(" ") : [], author, email, time: Number(time), refs: parsed, subject,
      head: parsed.some((r) => r.head || r.kind === "detached") };
    checkCommit(commit);
    if (!/^\d+$/.test(time) || !Number.isSafeInteger(commit.time)) throw new Error("Invalid commit time");
    commits.push(commit);
  }
  return commits;
}

export function parseStatus(text) {
  return text.split("\0").filter(Boolean).map((entry) => {
    const xy = entry.slice(0, 2), path = entry.slice(3);
    const status = xy === "??" ? "A" : xy.includes("U") || xy === "AA" || xy === "DD" ? "U" : xy.includes("D") ? "D" : xy.includes("A") ? "A" : "M";
    return { path, status, untracked: xy === "??", staged: status !== "U" && xy[0] !== " " && xy[0] !== "?" };
  });
}

export function withUncommitted(commits, changes, head) {
  if (!changes) return commits;
  return [{ hash: UNCOMMITTED, parents: head ? [head] : [], uncommitted: true, dashed: true, refs: [], head: false,
    subject: `Working changes · ${changes} uncommitted change${changes === 1 ? "" : "s"}`, author: "", email: "", time: null }, ...commits];
}

// Ref groups mirror gitmoire's groupRefs: a local branch and its remote twin
// are one chip (branch label, monitor + cloud icons); the checked-out branch
// is marked head; ordering is detached HEAD, head branch, locals, remotes, tags.
export function refGroupsOf(commit, headBranch = null) {
  const groups = [];
  const index = new Map();
  const hasLocal = commit.refs.some((r) => r.kind === "branch");
  for (const ref of commit.refs) {
    if (ref.kind === "detached") {
      if (!hasLocal) groups.push({ label: "HEAD", local: false, remote: false, tag: false, detached: true, head: true });
    } else if (ref.kind === "branch") {
      const i = index.get(ref.name);
      if (i !== undefined) groups[i].local = true;
      else { index.set(ref.name, groups.length); groups.push({ label: ref.name, local: true, remote: false, tag: false, detached: false, head: false }); }
    } else if (ref.kind === "remote") {
      const base = ref.name.slice(ref.name.indexOf("/") + 1);
      const i = index.get(base);
      if (i !== undefined) groups[i].remote = true;
      else { index.set(base, groups.length); groups.push({ label: base, local: false, remote: true, tag: false, detached: false, head: false }); }
    } else if (ref.kind === "tag") {
      groups.push({ label: ref.name, local: false, remote: false, tag: true, detached: false, head: false });
    }
  }
  const rank = (g) => g.detached ? 0 : g.local ? (g.label === headBranch ? 1 : 2) : g.remote ? 3 : 4;
  groups.sort((a, b) => rank(a) - rank(b));
  if (commit.head) {
    const headGroup = groups.find((g) => g.local && (headBranch ? g.label === headBranch : true));
    if (headGroup) headGroup.head = true;
  }
  return groups;
}

export const CHIP = { CHAR: 6.4, PADDING: 18, ICON: 14, OVERFLOW: 34 };

export function estimateChipWidth(group) {
  const icons = (group.local ? 1 : 0) + (group.remote ? 1 : 0) + (group.tag ? 1 : 0) + (group.head ? 1 : 0);
  return Math.round(group.label.length * CHIP.CHAR + CHIP.PADDING + icons * CHIP.ICON);
}

// gitmoire's fitGroups: the first chip always shows; later chips yield to a +n badge.
export function fitGroups(groups, available) {
  if (groups.length <= 1) return { shown: groups, hidden: 0 };
  const shown = [];
  let used = 0;
  for (let i = 0; i < groups.length; i += 1) {
    const width = estimateChipWidth(groups[i]);
    const reserve = i < groups.length - 1 ? CHIP.OVERFLOW : 0;
    if (shown.length > 0 && used + 4 + width + reserve > available) break;
    shown.push(groups[i]);
    used += (shown.length > 1 ? 4 : 0) + width;
  }
  return { shown, hidden: groups.length - shown.length };
}

// FNV-1a over the author's email (falling back to name) picks one of the
// bundled identicons, so the same author always shows the same photo tile.
export const AVATAR_COUNT = 32;
export function avatarIndex(email, name, count = AVATAR_COUNT) {
  const seed = (email || name || "wizard").trim().toLowerCase();
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return h % count;
}

export function layoutLanes(commits) {
  const lanes = [], dashed = [];
  const free = () => { const i = lanes.indexOf(null); return i < 0 ? lanes.length : i; };
  let width = 1;
  const rows = commits.map((commit) => {
    const before = lanes.slice(), wasDashed = dashed.slice(), segments = [];
    let lane = before.indexOf(commit.hash);
    if (lane < 0) { lane = free(); lanes[lane] = commit.hash; dashed[lane] = false; }
    before.forEach((hash, j) => {
      if (hash === null || hash === undefined) return;
      if (hash === commit.hash) {
        segments.push([j, 0, lane, 0.5, j, Boolean(wasDashed[j])]);
        if (j !== lane) { lanes[j] = null; dashed[j] = false; }
      } else segments.push([j, 0, j, 1, j, Boolean(wasDashed[j])]);
    });
    const [first, ...rest] = commit.parents;
    lanes[lane] = first ?? null;
    dashed[lane] = Boolean(first && commit.dashed);
    if (first) segments.push([lane, 0.5, lane, 1, lane, dashed[lane]]);
    for (const parent of rest) {
      let k = lanes.indexOf(parent);
      if (k < 0) { k = free(); lanes[k] = parent; dashed[k] = Boolean(commit.dashed); }
      segments.push([lane, 0.5, k, 1, k, dashed[k]]);
    }
    width = Math.max(width, before.length, lanes.length);
    while (lanes.length && lanes[lanes.length - 1] === null) { lanes.pop(); dashed.length = lanes.length; }
    return { lane, segments };
  });
  return { rows, width };
}

const shortHash = (hash) => hash.slice(0, 8);
const section = (...items) => items.filter(Boolean);
const item = (label, action) => ({ label, action });

export function menuFor(target, ctx) {
  const cur = ctx.current ?? "HEAD";
  let sections;
  if (target.kind === "uncommitted") {
    sections = [
      section(item("Show in Changes panel", { type: "showChanges" }),
        item("Open in gitmoire", { type: "openGitmoire" })),
    ];
  } else {
    const c = target.commit, hash = c.hash, short = shortHash(hash), here = hash === ctx.head, merge = c.parents.length > 1;
    sections = [
      section(item("Copy commit hash", { type: "copy", text: hash }),
        item("Copy commit subject", { type: "copy", text: c.subject })),
      section(!here && item("Create branch at this commit…", { type: "createBranch", hash, short }),
        !here && item("Checkout this commit…", { type: "checkoutCommit", hash, short }),
        item("Revert this commit…", { type: "revert", hash, short, merge })),
      section(item("Open in gitmoire", { type: "openGitmoire" })),
    ];
    void cur;
  }
  const out = [];
  for (const s of sections.filter((s) => s.length)) { if (out.length) out.push({ separator: true }); out.push(...s); }
  return out;
}

export const menuHeight = (items) => 10 + items.reduce((n, i) => n + (i.separator ? 9 : 30), 0);

export function dialogFor(action) {
  const a = action;
  switch (a.type) {
    case "checkoutCommit": return { title: "Checkout commit", detail: `Check out commit ${a.short}? You will be on a detached HEAD: new commits belong to no branch until you create one.`, confirm: "Checkout" };
    case "createBranch": return { title: "Create branch", detail: `At commit ${a.short}.`, inputs: [{ id: "name", label: "Branch name", value: "" }, { id: "checkout", label: "Check out the new branch", check: true, value: false }], confirm: "Create" };
    case "revert": return { title: "Revert commit", detail: `Add a commit that undoes ${a.short}?${a.merge ? " It's a merge commit: its changes against its first parent are used." : ""}`, confirm: "Revert", danger: true };
    default: return null;
  }
}

export function dialogHeight(spec) {
  const detail = spec.detail ? Math.ceil(spec.detail.length / 52) * 19 + 8 : 0;
  return Math.ceil(36 + 26 + detail + (spec.inputs ?? []).length * 52 + 30 + 52);
}

const nameValue = (v) => String(v?.name ?? "").trim();

export function commandsFor(a, v = {}) {
  if (["checkoutCommit", "createBranch", "revert"].includes(a.type) && !objectId(a.hash)) throw new Error("Invalid commit identity");
  if (a.type === "createBranch" && !refName(nameValue(v))) throw new Error("Invalid branch name");
  switch (a.type) {
    case "checkoutCommit": return [["checkout", "--detach", a.hash]];
    case "createBranch": return [v.checkout ? ["checkout", "-b", nameValue(v), a.hash] : ["branch", nameValue(v), a.hash]];
    case "revert": return [["revert", "--no-edit", ...(a.merge ? ["-m", "1"] : []), a.hash]];
    default: throw new Error("Unknown Git action");
  }
}

export function doneText(a, v = {}) {
  switch (a.type) {
    case "checkoutCommit": return `Checked out ${a.short}`;
    case "createBranch": return `Created branch ${nameValue(v)}`;
    case "revert": return `Reverted ${a.short}`;
    default: return "Done";
  }
}

export function gitError(result) {
  const lines = (result.stderr || result.stdout || "").split("\n").map((l) => l.trimEnd()).filter((l) => l && !l.startsWith("hint:"));
  return lines.slice(-6).join("\n") || `git exited with ${result.code}`;
}

export function filesArgs(commit) {
  checkCommit(commit);
  if (commit.parents.length) return ["diff", "--name-status", "--no-renames", commit.parents[0], commit.hash];
  return ["diff-tree", "--root", "--no-commit-id", "--name-status", "-r", commit.hash];
}

export function parseNameStatus(text) {
  return text.split("\n").filter(Boolean).map((line) => {
    const [status, ...path] = line.split("\t");
    return { status: (status || "?")[0], path: path.join("\t") };
  });
}
