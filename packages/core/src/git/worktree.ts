export function worktreeBranchSlug(branch: string): string {
  return branch
    .trim()
    .replace(/^refs\/heads\//, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .replace(/-{2,}/g, '-');
}

export function worktreeFolderName(repoName: string, branch: string): string {
  const slug = worktreeBranchSlug(branch);
  const base = repoName.trim() || 'worktree';
  return slug ? `${base}-${slug}` : base;
}

function pathSeparator(path: string): string {
  return path.includes('\\') && !path.includes('/') ? '\\' : '/';
}

export function joinPath(parent: string, child: string): string {
  const trimmed = parent.replace(/[\\/]+$/, '');
  const separator = pathSeparator(parent);
  return trimmed ? `${trimmed}${separator}${child}` : `${separator}${child}`;
}

export function pathLeaf(path: string): string {
  return path.replace(/[\\/]+$/, '').split(/[\\/]/).filter(Boolean).pop() ?? '';
}

export function suggestWorktreePath(parentDir: string, repoName: string, branch: string): string {
  return joinPath(parentDir, worktreeFolderName(repoName, branch));
}

export function suggestWorktreeLocation(
  worktreeRoot: string | null | undefined,
  repoPath: string,
  branch: string,
): string {
  const repoName = pathLeaf(repoPath) || 'worktree';
  const root = (worktreeRoot ?? '').trim();
  if (!root) return suggestWorktreePath(parentDirectory(repoPath), repoName, branch);
  return joinPath(joinPath(root, repoName), worktreeBranchSlug(branch) || repoName);
}

export function parentDirectory(path: string): string {
  const trimmed = path.replace(/[\\/]+$/, '');
  const index = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  return index <= 0 ? trimmed : trimmed.slice(0, index);
}

export function worktreeHueFor(key: string): number {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hue = Math.abs(hash) % 360;
  return hue < 24 ? hue + 48 : hue;
}

export function worktreeLogoFilter(hue: number): string {
  return `hue-rotate(${Math.round(hue)}deg)`;
}

export function worktreeGroupHueFor(worktreePath: string, mainPath?: string | null): number {
  const key = mainPath && mainPath !== worktreePath ? mainPath : worktreePath;
  return worktreeHueFor(key);
}

function parseHexToHsl(hex: string): { h: number; s: number; l: number } | null {
  const clean = hex.replace('#', '').trim();
  if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

function hslToHexString(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) {
    r = c;
    g = x;
  } else if (hue < 120) {
    r = x;
    g = c;
  } else if (hue < 180) {
    g = c;
    b = x;
  } else if (hue < 240) {
    g = x;
    b = c;
  } else if (hue < 300) {
    r = x;
    b = c;
  } else {
    r = c;
    b = x;
  }
  const channel = (value: number) =>
    Math.round((value + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(r)}${channel(g)}${channel(b)}`.toUpperCase();
}

export function shiftHexHue(hex: string, degrees: number): string | null {
  const hsl = parseHexToHsl(hex);
  if (!hsl) return null;
  if (hsl.s < 0.02) return hex.toUpperCase();
  return hslToHexString(hsl.h + degrees, hsl.s, hsl.l);
}
