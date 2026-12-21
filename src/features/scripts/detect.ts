export interface DetectedScript {
  id: string;
  label: string;
  group: string;
  detail: string;
  invocation: string;
  cwdRel: string;
  program: string;
  args: string[];
}

export interface DetectOptions {
  isWindows: boolean;
}

export const SCRIPT_MANIFESTS = [
  'package.json',
  'composer.json',
  'deno.json',
  'deno.jsonc',
  'Makefile',
  'makefile',
  'GNUmakefile',
  'justfile',
  'Justfile',
  'JUSTFILE',
  'Rakefile',
  'rakefile',
] as const;

const SCRIPT_FOLDERS = ['scripts', 'script', 'bin'];

const ROOT_SCRIPT_EXTENSIONS = new Set([
  '.sh',
  '.bash',
  '.zsh',
  '.fish',
  '.py',
  '.rb',
  '.pl',
  '.php',
  '.ps1',
  '.bat',
  '.cmd',
]);

function extensionOf(path: string): string {
  const name = path.split('/').pop() ?? path;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot).toLowerCase() : '';
}

function basenameOf(path: string): string {
  return path.split('/').pop() ?? path;
}

export function commandPreview(program: string, args: string[]): string {
  return [program, ...args]
    .map((part) => (/[\s"]/.test(part) ? `"${part.replace(/"/g, '\\"')}"` : part))
    .join(' ');
}

export function packageManagerFor(files: readonly string[], packageJsonText?: string | null): string {
  const set = new Set(files);
  if (set.has('pnpm-lock.yaml') || set.has('pnpm-workspace.yaml')) return 'pnpm';
  if (set.has('yarn.lock')) return 'yarn';
  if (set.has('bun.lockb') || set.has('bun.lock')) return 'bun';
  if (set.has('package-lock.json')) return 'npm';
  if (packageJsonText) {
    try {
      const parsed = JSON.parse(packageJsonText) as { packageManager?: unknown };
      if (typeof parsed.packageManager === 'string') {
        const name = parsed.packageManager.split('@')[0]?.trim().toLowerCase();
        if (name === 'pnpm' || name === 'yarn' || name === 'bun' || name === 'npm') return name;
      }
    } catch {
      return 'npm';
    }
  }
  return 'npm';
}

function parseJsonLoose(text: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    try {
      const cleaned = stripJsonComments(text).replace(/,\s*([}\]])/g, '$1');
      const parsed: unknown = JSON.parse(cleaned);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
}

function stripJsonComments(text: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1] ?? '';
    if (inString) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      out += '\n';
    } else if (ch === '/' && next === '*') {
      i += 2;
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++;
      i++;
    } else {
      out += ch;
    }
  }
  return out;
}

function stringRecord(value: unknown): Array<[string, string]> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return [];
  const entries: Array<[string, string]> = [];
  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (typeof entry === 'string') entries.push([key, entry]);
    else if (Array.isArray(entry)) {
      const commands = entry.filter((item): item is string => typeof item === 'string');
      if (commands.length > 0) entries.push([key, commands.join(' && ')]);
    } else if (entry && typeof entry === 'object') {
      const inner = Object.values(entry as Record<string, unknown>).filter(
        (item): item is string => typeof item === 'string',
      );
      if (inner.length > 0) entries.push([key, inner.join(' && ')]);
    }
  }
  return entries;
}

export function parseMakefileTargets(text: string): string[] {
  const targets: string[] = [];
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    if (!line || line[0] === '\t' || line[0] === ' ' || line.startsWith('#')) continue;
    const match = /^([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*::?(?![=])\s*(?:[^#]*)$/.exec(line);
    if (!match) continue;
    const name = match[1];
    if (name.startsWith('.') || name.includes('%') || name.includes('$')) continue;
    if (seen.has(name)) continue;
    seen.add(name);
    targets.push(name);
  }
  return targets;
}

export function parseJustfileTargets(text: string): string[] {
  const targets: string[] = [];
  const seen = new Set<string>();
  for (const line of text.split(/\r?\n/)) {
    if (!line || line[0] === ' ' || line[0] === '\t' || line.startsWith('#')) continue;
    if (/^[A-Za-z_][\w-]*\s*:=/.test(line)) continue;
    const match = /^([A-Za-z_][\w-]*)(?:\s+[^:=\n]*)?:(?![=])(\s|$)/.exec(line);
    if (!match) continue;
    const name = match[1];
    if (seen.has(name)) continue;
    seen.add(name);
    targets.push(name);
  }
  return targets;
}

export function parseRakefileTasks(text: string): string[] {
  const tasks: string[] = [];
  const seen = new Set<string>();
  const pattern = /\btask\s+(?::([A-Za-z0-9_:-]+)|["']([A-Za-z0-9_:-]+)["']|([A-Za-z0-9_:-]+)\s*:)/g;
  for (const match of text.matchAll(pattern)) {
    const name = match[1] ?? match[2] ?? match[3];
    if (!name || seen.has(name)) continue;
    seen.add(name);
    tasks.push(name);
  }
  return tasks;
}

export function scriptCommandForFile(
  relPath: string,
  isWindows: boolean,
  inScriptFolder: boolean,
): { program: string; args: string[] } | null {
  const ext = extensionOf(relPath);
  switch (ext) {
    case '.sh':
    case '.bash':
      return { program: 'bash', args: [relPath] };
    case '.zsh':
      return { program: 'zsh', args: [relPath] };
    case '.fish':
      return { program: 'fish', args: [relPath] };
    case '.py':
      return { program: isWindows ? 'python' : 'python3', args: [relPath] };
    case '.rb':
      return { program: 'ruby', args: [relPath] };
    case '.pl':
      return { program: 'perl', args: [relPath] };
    case '.php':
      return { program: 'php', args: [relPath] };
    case '.js':
    case '.mjs':
    case '.cjs':
    case '.mts':
    case '.cts':
    case '.ts':
      return inScriptFolder ? { program: 'node', args: [relPath] } : null;
    case '.ps1':
      return isWindows
        ? { program: 'powershell', args: ['-ExecutionPolicy', 'Bypass', '-File', relPath] }
        : { program: 'pwsh', args: ['-File', relPath] };
    case '.bat':
    case '.cmd':
      return isWindows ? { program: 'cmd', args: ['/c', relPath] } : null;
    case '':
      return inScriptFolder && !isWindows ? { program: `./${relPath}`, args: [] } : null;
    default:
      return null;
  }
}

function manifestScript(
  group: string,
  label: string,
  detail: string,
  program: string,
  args: string[],
): DetectedScript {
  return {
    id: `${group}:${label}`,
    label,
    group,
    detail,
    invocation: commandPreview(program, args),
    cwdRel: '',
    program,
    args,
  };
}

export function detectScripts(
  files: readonly string[],
  contents: Record<string, string>,
  options: DetectOptions,
): DetectedScript[] {
  const out: DetectedScript[] = [];
  const fileSet = new Set(files);

  const packageText = contents['package.json'];
  if (fileSet.has('package.json') && packageText) {
    const parsed = parseJsonLoose(packageText);
    const manager = packageManagerFor(files, packageText);
    for (const [name, command] of stringRecord(parsed?.scripts)) {
      out.push(manifestScript(manager, name, command, manager, ['run', name]));
    }
  }

  const composerText = contents['composer.json'];
  if (fileSet.has('composer.json') && composerText) {
    const parsed = parseJsonLoose(composerText);
    for (const [name, command] of stringRecord(parsed?.scripts)) {
      out.push(manifestScript('composer', name, command, 'composer', ['run-script', name]));
    }
  }

  for (const denoFile of ['deno.json', 'deno.jsonc'] as const) {
    const text = contents[denoFile];
    if (!fileSet.has(denoFile) || !text) continue;
    const parsed = parseJsonLoose(text);
    for (const [name, command] of stringRecord(parsed?.tasks)) {
      out.push(manifestScript('deno', name, command, 'deno', ['task', name]));
    }
    break;
  }

  const makefile = ['Makefile', 'makefile', 'GNUmakefile'].find((name) => fileSet.has(name));
  if (makefile && contents[makefile]) {
    for (const target of parseMakefileTargets(contents[makefile])) {
      out.push(manifestScript('make', target, `make ${target}`, 'make', [target]));
    }
  }

  const justfile = ['justfile', 'Justfile', 'JUSTFILE'].find((name) => fileSet.has(name));
  if (justfile && contents[justfile]) {
    for (const target of parseJustfileTargets(contents[justfile])) {
      out.push(manifestScript('just', target, `just ${target}`, 'just', [target]));
    }
  }

  const rakefile = ['Rakefile', 'rakefile'].find((name) => fileSet.has(name));
  if (rakefile && contents[rakefile]) {
    for (const task of parseRakefileTasks(contents[rakefile])) {
      out.push(manifestScript('rake', task, `rake ${task}`, 'rake', [task]));
    }
  }

  const sorted = [...files].sort((a, b) => a.localeCompare(b));
  const folderFiles = sorted.filter((file) => SCRIPT_FOLDERS.includes(file.split('/')[0] ?? ''));
  const rootFiles = sorted.filter(
    (file) => !SCRIPT_FOLDERS.includes(file.split('/')[0] ?? '') && !file.includes('/'),
  );
  for (const file of folderFiles) {
    const segments = file.split('/');
    const command = scriptCommandForFile(file, options.isWindows, true);
    if (!command) continue;
    out.push({
      id: `file:${file}`,
      label: basenameOf(file),
      group: `${segments[0]}/`,
      detail: file,
      invocation: commandPreview(command.program, command.args),
      cwdRel: '',
      program: command.program,
      args: command.args,
    });
  }

  for (const file of rootFiles) {
    if (!ROOT_SCRIPT_EXTENSIONS.has(extensionOf(file))) continue;
    const command = scriptCommandForFile(file, options.isWindows, false);
    if (!command) continue;
    out.push({
      id: `file:${file}`,
      label: basenameOf(file),
      group: 'Root scripts',
      detail: file,
      invocation: commandPreview(command.program, command.args),
      cwdRel: '',
      program: command.program,
      args: command.args,
    });
  }

  return out;
}
