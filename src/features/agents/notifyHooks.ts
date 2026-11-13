/**
 * Per-launch notification wiring for agent CLIs (OpenCode is handled by its installed plugin).
 * Each hook shells out to `gitmoire _agent notify --to user`, which the orchestra bus turns into
 * the same "needs you" / "finished" toasts and attention badges OpenCode already produces.
 */

function baseName(program: string): string {
  const base = program.split(/[\/]/).filter(Boolean).pop()?.toLowerCase() ?? '';
  return base.replace(/\.(exe|cmd|bat|ps1)$/, '');
}

export type HookFamily = 'claude' | 'codex' | 'antigravity' | 'cursor';

export function hookFamily(program: string): HookFamily | null {
  const base = baseName(program);
  if (base === 'claude') return 'claude';
  if (base === 'codex') return 'codex';
  if (base === 'agy' || base === 'antigravity') return 'antigravity';
  if (base === 'cursor-agent' || base === 'agent') return 'cursor';
  return null;
}

function notifyCommand(exe: string, status: 'done' | 'waiting', text: string): string {
  return `"${exe.replaceAll('\\', '/')}" _agent notify --to user --status ${status} "${text}"`;
}

function hookSettings(exe: string): string {
  const entry = (status: 'done' | 'waiting', text: string) => ({
    hooks: [{ type: 'command', command: notifyCommand(exe, status, text), timeout: 10 }],
  });
  return JSON.stringify({
    hooks: {
      Notification: [entry('waiting', 'Needs your input')],
      Stop: [entry('done', 'Finished this turn')],
    },
  });
}

/** Extra CLI args that make the agent report "needs input" / "done" back to gitmoire. */
export function notifyArgsFor(
  program: string,
  existingArgs: string[],
  env: Record<string, string> | undefined,
): string[] {
  const exe = env?.GITMOIRE_CLI;
  if (!exe || !env?.GITMOIRE_AGENT) return [];
  if (existingArgs.some((a) => a === '--settings' || a.startsWith('--settings='))) return [];
  switch (hookFamily(program)) {
    case 'claude':
    case 'antigravity':
      return ['--settings', hookSettings(exe)];
    case 'codex': {
      const notify = ['_agent', 'notify', '--to', 'user', '--status', 'done', '--hook'];
      const argv = [exe.replaceAll('\\', '/'),...notify];
      return [
        '-c',
        `notify=${JSON.stringify(argv)}`,
        '-c',
        'tui.notifications=true',
        '-c',
        'tui.notification_method="bel"',
      ];
    }
    default:
      return [];
  }
}
