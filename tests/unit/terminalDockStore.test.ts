import { beforeEach, describe, expect, it } from 'vitest';
import { dockPaneLabel, useTerminalDock } from '@/features/terminal/store';

function reset(): void {
  useTerminalDock.setState({ panesByRepo: {}, activePaneByRepo: {}, spawnByPane: {} });
}

describe('terminal dock store', () => {
  beforeEach(reset);

  it('creates a main pane on ensure and keeps existing panes', () => {
    const store = useTerminalDock.getState();
    store.ensureRepo('/tmp/repo');
    expect(useTerminalDock.getState().panesByRepo['/tmp/repo']).toEqual(['main']);
    expect(useTerminalDock.getState().activePaneByRepo['/tmp/repo']).toBe('main');
    const added = store.addPane('/tmp/repo');
    store.ensureRepo('/tmp/repo');
    expect(useTerminalDock.getState().panesByRepo['/tmp/repo']).toEqual(['main', added]);
  });

  it('records spawn program info and labels panes', () => {
    const store = useTerminalDock.getState();
    store.ensureRepo('/tmp/repo');
    const id = store.addPane('/tmp/repo', {
      cwd: '/tmp/repo',
      program: '/usr/local/bin/claude',
      args: [],
    });
    const state = useTerminalDock.getState();
    expect(state.activePaneByRepo['/tmp/repo']).toBe(id);
    expect(state.spawnByPane[`/tmp/repo::${id}`]).toEqual({
      program: '/usr/local/bin/claude',
      cwd: '/tmp/repo',
    });
    expect(dockPaneLabel(0)).toBe('Terminal 1');
    expect(dockPaneLabel(1, state.spawnByPane[`/tmp/repo::${id}`])).toBe('Terminal 2 · claude');
    expect(
      dockPaneLabel(0, { program: 'C:\\tools\\pwsh.exe', cwd: '/tmp/repo' }),
    ).toBe('Terminal 1 · pwsh.exe');
  });

  it('falls the active pane back when the active pane closes', () => {
    const store = useTerminalDock.getState();
    store.ensureRepo('/tmp/repo');
    const second = store.addPane('/tmp/repo');
    const third = store.addPane('/tmp/repo');
    store.setActivePane('/tmp/repo', second);
    store.closePane('/tmp/repo', second);
    const state = useTerminalDock.getState();
    expect(state.panesByRepo['/tmp/repo']).toEqual(['main', third]);
    expect(state.activePaneByRepo['/tmp/repo']).toBe(third);
  });

  it('closing the last pane leaves an empty list that ensure refills with main', () => {
    const store = useTerminalDock.getState();
    store.ensureRepo('/tmp/repo');
    store.closePane('/tmp/repo', 'main');
    expect(useTerminalDock.getState().panesByRepo['/tmp/repo']).toEqual([]);
    expect(useTerminalDock.getState().activePaneByRepo['/tmp/repo']).toBeUndefined();
    store.ensureRepo('/tmp/repo');
    expect(useTerminalDock.getState().panesByRepo['/tmp/repo']).toEqual(['main']);
    expect(useTerminalDock.getState().activePaneByRepo['/tmp/repo']).toBe('main');
  });

  it('ignores activating a pane that is not in the list', () => {
    const store = useTerminalDock.getState();
    store.ensureRepo('/tmp/repo');
    store.setActivePane('/tmp/repo', 'missing');
    expect(useTerminalDock.getState().activePaneByRepo['/tmp/repo']).toBe('main');
  });

  it('keeps repos independent', () => {
    const store = useTerminalDock.getState();
    store.ensureRepo('/tmp/a');
    store.ensureRepo('/tmp/b');
    const added = store.addPane('/tmp/a');
    store.closePane('/tmp/a', added);
    expect(useTerminalDock.getState().panesByRepo['/tmp/a']).toEqual(['main']);
    expect(useTerminalDock.getState().panesByRepo['/tmp/b']).toEqual(['main']);
  });
});
