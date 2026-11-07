import { toast } from 'sonner';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { useSettings } from '@/features/settings/store';
import { terminalThemeFromTokens, type TerminalSurfaceVariant } from './theme';

const ALT_ARROW_FINAL: Record<string, string> = {
  ArrowUp: 'A',
  ArrowDown: 'B',
  ArrowRight: 'C',
  ArrowLeft: 'D',
};

export interface XtermSession {
  terminal: Terminal;
  fit: FitAddon;
  container: HTMLDivElement;
  variant: TerminalSurfaceVariant;
  termId: number | null;
  unlisteners: Array<() => void>;
  killed: boolean;
  exited: boolean;
  opened: boolean;
  send: ((data: string) => void) | null;
}

export const terminalPaneNavHijack = { current: false };

export function createXtermSession(variant: TerminalSurfaceVariant = 'dock'): XtermSession {
  const container = document.createElement('div');
  container.style.width = '100%';
  container.style.height = '100%';
  const session: XtermSession = {
    terminal: null as unknown as Terminal,
    fit: null as unknown as FitAddon,
    container,
    variant,
    termId: null,
    unlisteners: [],
    killed: false,
    exited: false,
    opened: false,
    send: null,
  };
  const terminal = new Terminal({
    fontFamily: useSettings.getState().terminalFont || "'JetBrains Mono', monospace",
    fontSize: 12,
    cursorBlink: true,
    scrollback: 5000,
    theme: terminalThemeFromTokens(variant),
  });
  session.terminal = terminal;
  const fit = new FitAddon();
  session.fit = fit;
  terminal.loadAddon(fit);
  terminal.onSelectionChange(() => {
    const copyOnSelect =
      variant === 'agent'
        ? useSettings.getState().agentTerminalCopyOnSelect
        : useSettings.getState().terminalCopyOnSelect;
    if (!copyOnSelect) return;
    if (!terminal.hasSelection()) return;
    const text = terminal.getSelection();
    if (!text) return;
    void navigator.clipboard.writeText(text).catch(() => undefined);
  });
  terminal.attachCustomKeyEventHandler((event) => {
    if (event.type !== 'keydown') return true;
    if (event.key === 'Enter' && event.shiftKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      if (session.send) session.send('\n');
      else terminal.write('\r\n');
      return false;
    }
    const altArrow = ALT_ARROW_FINAL[event.key];
    if (altArrow && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      const sequence = `\x1b[1;3${altArrow}`;
      if (session.send) session.send(sequence);
      else terminal.paste(sequence);
      return false;
    }
    const keyLower = event.key.toLowerCase();
    if (event.ctrlKey && !event.metaKey && !event.altKey && keyLower === 'w') {
      return false;
    }
    if (event.ctrlKey && event.shiftKey && !event.metaKey && !event.altKey && keyLower === 'd') {
      return false;
    }
    if (event.ctrlKey && !event.metaKey && !event.altKey && (event.key === '[' || event.key === ']')) {
      return false;
    }
    if (
      event.ctrlKey &&
      !event.metaKey &&
      !event.altKey &&
      (keyLower === 'tab' || keyLower === 'pagedown' || keyLower === 'pageup')
    ) {
      return false;
    }
    if (!event.ctrlKey || !event.shiftKey) {
      return true;
    }
    const key = event.key.toLowerCase();
    if (key === 'c') {
      if (!terminal.hasSelection()) return false;
      const text = terminal.getSelection();
      if (text) void navigator.clipboard.writeText(text).catch(() => undefined);
      return false;
    }
    if (key === 'v') {
      void (async () => {
        try {
          const text = await navigator.clipboard.readText();
          if (text) terminal.paste(text);
        } catch {
          toast.error('Could not read clipboard');
        }
      })();
      return false;
    }
    return true;
  });
  return session;
}

export function attachSessionToHost(session: XtermSession, host: HTMLElement): () => void {
  host.appendChild(session.container);
  if (!session.opened) {
    session.opened = true;
    session.terminal.open(session.container);
  }
  session.terminal.options.theme = terminalThemeFromTokens(session.variant);
  try {
    session.fit.fit();
  } catch {}
  const attached = session;
  const observer = new ResizeObserver(() => {
    try {
      attached.fit.fit();
    } catch {}
  });
  observer.observe(host);
  return () => {
    observer.disconnect();
    attached.container.remove();
  };
}

export function copyTerminalSelection(session: XtermSession): void {
  const text = session.terminal.getSelection();
  if (!text) return;
  void navigator.clipboard
    .writeText(text)
    .then(() => session.terminal.focus())
    .catch(() => {
      toast.error('Could not copy to clipboard');
    });
}

export function pasteClipboardIntoTerminal(session: XtermSession): void {
  void (async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) session.terminal.paste(text);
      session.terminal.focus();
    } catch {
      toast.error('Could not read clipboard');
    }
  })();
}
