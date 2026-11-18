import { toast } from 'sonner';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { ipc } from '@/core/ipc';
import { useSettings } from '@/features/settings/store';
import { isAppShortcutClaim } from './appShortcutClaim';
import { sendTerminalInput } from './inputBuffer';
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
  pendingInput: string[];
  repoPath: string | null;
}

export const terminalPaneNavHijack = { current: false };

function imageFromClipboardItems(items: DataTransferItemList | null | undefined): Blob | null {
  if (!items) return null;
  for (const item of Array.from(items)) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile();
      if (file) return file;
    }
  }
  return null;
}

async function readClipboardImage(): Promise<Blob | null> {
  try {
    const items = await navigator.clipboard.read();
    for (const item of items) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (type) return await item.getType(type);
    }
  } catch {}
  return null;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onload = () => {
      const result = String(reader.result ?? '');
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.readAsDataURL(blob);
  });
}

export async function insertPastedImage(session: XtermSession, blob: Blob): Promise<void> {
  if (!session.repoPath) {
    toast.error('Images can only be pasted into a repository terminal');
    return;
  }
  try {
    const path = await ipc.pasteImageSave(session.repoPath, await blobToBase64(blob));
    const typed = /\s/.test(path) ? `"${path}"` : path;
    session.terminal.paste(`${typed} `);
    session.terminal.focus();
  } catch (error) {
    toast.error(`Could not save pasted image: ${(error as { message?: string }).message ?? error}`);
  }
}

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
    pendingInput: [],
    repoPath: null,
  };
  container.addEventListener(
    'paste',
    (event) => {
      const image = imageFromClipboardItems(event.clipboardData?.items);
      if (!image) return;
      event.preventDefault();
      event.stopPropagation();
      void insertPastedImage(session, image);
    },
    true,
  );
  const terminal = new Terminal({
    fontFamily: useSettings.getState().terminalFont || "'JetBrains Mono', monospace",
    fontSize: 12,
    cursorBlink: true,
    scrollback: 5000,
    allowTransparency: true,
    theme: terminalThemeFromTokens(variant),
  });
  session.terminal = terminal;
  const fit = new FitAddon();
  session.fit = fit;
  terminal.loadAddon(fit);
  terminal.onData((data) => sendTerminalInput(session, data));
  terminal.onSelectionChange(() => {
    if (!useSettings.getState().terminalCopyOnSelect) return;
    if (!terminal.hasSelection()) return;
    const text = terminal.getSelection();
    if (!text) return;
    void navigator.clipboard.writeText(text).catch(() => undefined);
  });
  terminal.attachCustomKeyEventHandler((event) => {
    if (event.type !== 'keydown') return true;
    if (event.key === 'Enter' && event.shiftKey && !event.ctrlKey && !event.metaKey) {
      event.preventDefault();
      sendTerminalInput(session, '\n');
      return false;
    }
    const altArrow = ALT_ARROW_FINAL[event.key];
    if (altArrow && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      sendTerminalInput(session, `\x1b[1;3${altArrow}`);
      return false;
    }
    if (isAppShortcutClaim(event)) {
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
      // Stop the browser's native paste too, otherwise xterm also receives a paste event and
      // the clipboard is inserted twice.
      event.preventDefault();
      pasteClipboardIntoTerminal(session);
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
    const image = await readClipboardImage();
    if (image) {
      await insertPastedImage(session, image);
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      if (text) session.terminal.paste(text);
      session.terminal.focus();
    } catch {
      toast.error('Could not read clipboard');
    }
  })();
}
