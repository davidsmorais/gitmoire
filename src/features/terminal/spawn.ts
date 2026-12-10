import { ipc, isTauri, listen } from '@/core/ipc';
import { flushTerminalInput } from './inputBuffer';
import { takeTerminalSpawn, type TerminalSession } from './sessions';

export function spawnDockShell(session: TerminalSession, repoPath: string, paneId: string): void {
  const { terminal } = session;
  const spawn = takeTerminalSpawn(repoPath, paneId);
  const cwd = spawn?.cwd ?? repoPath;
  if (!isTauri()) {
    if (spawn) {
      terminal.writeln(`gitmoire demo terminal — would run: ${[spawn.program, ...spawn.args].join(' ')}`);
      terminal.writeln(`cwd: ${cwd}`);
    } else {
      terminal.writeln('gitmoire demo terminal — PTY available in the desktop app.');
    }
    terminal.write('$ ');
    session.send = (data) => {
      if (data === '\r') terminal.write('\r\n$ ');
      else if (data === '\x7f') terminal.write('\b \b');
      else terminal.write(data);
    };
    flushTerminalInput(session);
    return;
  }
  void (async () => {
    try {
      const id = await ipc.termCreate(
        cwd,
        terminal.cols,
        terminal.rows,
        spawn?.program,
        spawn?.args,
      );
      if (session.killed) {
        void ipc.termKill(id);
        return;
      }
      session.termId = id;
      session.send = (data) => void ipc.termWrite(id, data);
      flushTerminalInput(session);
      const dataUnlisten = await listen(`term-data-${id}`, (payload) => {
        terminal.write((payload as { data: string }).data);
      });
      if (session.killed) {
        dataUnlisten();
        return;
      }
      session.unlisteners.push(dataUnlisten);
      const exitUnlisten = await listen(`term-exit-${id}`, () => {
        session.exited = true;
        terminal.writeln('\r\n[process exited]');
      });
      if (session.killed) {
        exitUnlisten();
        return;
      }
      session.unlisteners.push(exitUnlisten);
      terminal.onResize(({ cols, rows }) => void ipc.termResize(id, cols, rows));
    } catch (error) {
      if (session.killed) return;
      session.exited = true;
      terminal.writeln(
        `\r\n[could not start shell: ${(error as { message?: string }).message ?? error}]`,
      );
    }
  })();
}
