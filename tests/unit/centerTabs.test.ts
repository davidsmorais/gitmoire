import { beforeEach, describe, expect, it } from 'vitest';
import { useUi } from '@/features/ui/store';
import { useClosedTabs } from '@/features/ui/closedTabs';
import { useEditorStore } from '@/features/editor/editorStore';
import { highlightCode, languageOf } from '@/shared/highlight';
import { matches } from '@/shared/useShortcuts';

describe('centerTabs and editorStore', () => {
  beforeEach(() => {
    useUi.getState().closeAllCenterTabs();
    useClosedTabs.getState().clear();
    useClosedTabs.getState().setContextRepoPath(null);
    useEditorStore.getState().clearAllDrafts();
  });

  it('manages editor tabs and active selection', () => {
    const ui = useUi.getState();
    expect(ui.centerTabs).toHaveLength(0);
    expect(ui.activeCenterTabId).toBe('graph');

    ui.openEditorTab('vite.config.ts');
    const s1 = useUi.getState();
    expect(s1.centerTabs).toHaveLength(1);
    expect(s1.centerTabs[0]).toMatchObject({
      id: 'editor:vite.config.ts',
      kind: 'editor',
      file: 'vite.config.ts',
      title: 'vite.config.ts',
    });
    expect(s1.activeCenterTabId).toBe('editor:vite.config.ts');
    expect(s1.centerEditor).toBe('vite.config.ts');

    ui.openEditorTab('package.json');
    const s2 = useUi.getState();
    expect(s2.centerTabs).toHaveLength(2);
    expect(s2.activeCenterTabId).toBe('editor:package.json');
    expect(s2.centerEditor).toBe('package.json');

    ui.openEditorTab('vite.config.ts');
    const s3 = useUi.getState();
    expect(s3.centerTabs).toHaveLength(2);
    expect(s3.activeCenterTabId).toBe('editor:vite.config.ts');
    expect(s3.centerEditor).toBe('vite.config.ts');
  });

  it('manages diff tabs with staged and unstaged state', () => {
    const ui = useUi.getState();
    ui.openDiffTab({ path: 'src/App.tsx', staged: false });
    const s1 = useUi.getState();
    expect(s1.centerTabs).toHaveLength(1);
    expect(s1.centerTabs[0].kind).toBe('diff');
    expect(s1.centerTabs[0].title).toBe('App.tsx');
    expect(s1.centerDiff).toEqual({ path: 'src/App.tsx', staged: false });
    expect(s1.sidebarHiddenForDiff).toBe(true);

    ui.openDiffTab({ path: 'src/App.tsx', staged: true });
    const s2 = useUi.getState();
    expect(s2.centerTabs).toHaveLength(2);
    expect(s2.activeCenterTabId).toBe('diff:wc:1:src/App.tsx');
    expect(s2.centerDiff).toEqual({ path: 'src/App.tsx', staged: true });
  });

  it('switches between tabs and root graph', () => {
    const ui = useUi.getState();
    ui.openEditorTab('file1.ts');
    ui.openEditorTab('file2.ts');
    expect(useUi.getState().activeCenterTabId).toBe('editor:file2.ts');

    ui.setActiveCenterTab('graph');
    const s1 = useUi.getState();
    expect(s1.activeCenterTabId).toBe('graph');
    expect(s1.centerEditor).toBeNull();
    expect(s1.centerTabs).toHaveLength(2);

    ui.setActiveCenterTab('editor:file1.ts');
    const s2 = useUi.getState();
    expect(s2.activeCenterTabId).toBe('editor:file1.ts');
    expect(s2.centerEditor).toBe('file1.ts');
  });

  it('activates adjacent tab when current active tab is closed', () => {
    const ui = useUi.getState();
    ui.openEditorTab('a.ts');
    ui.openEditorTab('b.ts');
    ui.openEditorTab('c.ts');
    expect(useUi.getState().activeCenterTabId).toBe('editor:c.ts');

    ui.closeCenterTab('editor:c.ts');
    const s1 = useUi.getState();
    expect(s1.centerTabs.map((t) => t.id)).toEqual(['editor:a.ts', 'editor:b.ts']);
    expect(s1.activeCenterTabId).toBe('editor:b.ts');

    ui.closeCenterTab('editor:a.ts');
    const s2 = useUi.getState();
    expect(s2.centerTabs.map((t) => t.id)).toEqual(['editor:b.ts']);
    expect(s2.activeCenterTabId).toBe('editor:b.ts');

    ui.closeCenterTab('editor:b.ts');
    const s3 = useUi.getState();
    expect(s3.centerTabs).toHaveLength(0);
    expect(s3.activeCenterTabId).toBe('graph');
    expect(s3.centerEditor).toBeNull();
  });

  it('supports closeOtherCenterTabs and closeAllCenterTabs', () => {
    const ui = useUi.getState();
    ui.openEditorTab('1.ts');
    ui.openEditorTab('2.ts');
    ui.openEditorTab('3.ts');

    ui.closeOtherCenterTabs('editor:2.ts');
    const s1 = useUi.getState();
    expect(s1.centerTabs).toHaveLength(1);
    expect(s1.centerTabs[0].id).toBe('editor:2.ts');
    expect(s1.activeCenterTabId).toBe('editor:2.ts');

    ui.closeAllCenterTabs();
    const s2 = useUi.getState();
    expect(s2.centerTabs).toHaveLength(0);
    expect(s2.activeCenterTabId).toBe('graph');
  });

  it('supports moveCenterTab to reorder tabs', () => {
    const ui = useUi.getState();
    ui.openEditorTab('x.ts');
    ui.openEditorTab('y.ts');
    ui.openEditorTab('z.ts');

    ui.moveCenterTab('editor:z.ts', 'editor:x.ts');
    const s = useUi.getState();
    expect(s.centerTabs.map((t) => t.file)).toEqual(['z.ts', 'x.ts', 'y.ts']);
  });

  it('tracks drafts and dirty status in editorStore', () => {
    const store = useEditorStore.getState();
    expect(store.isDirty('foo.ts')).toBe(false);

    store.initDraft('foo.ts', 'const x = 1;');
    expect(useEditorStore.getState().isDirty('foo.ts')).toBe(false);
    expect(useEditorStore.getState().getDraft('foo.ts')).toBe('const x = 1;');

    store.setDraft('foo.ts', 'const x = 2;');
    expect(useEditorStore.getState().isDirty('foo.ts')).toBe(true);

    store.setSaved('foo.ts', 'const x = 2;');
    expect(useEditorStore.getState().isDirty('foo.ts')).toBe(false);

    store.discardDraft('foo.ts');
    expect(useEditorStore.getState().getDraft('foo.ts')).toBeNull();
  });

  it('detects file languages correctly', () => {
    expect(languageOf('vite.config.ts')).toBe('typescript');
    expect(languageOf('Component.tsx')).toBe('typescript');
    expect(languageOf('main.rs')).toBe('rust');
    expect(languageOf('script.py')).toBe('python');
    expect(languageOf('server.go')).toBe('go');
    expect(languageOf('styles.css')).toBe('css');
    expect(languageOf('index.html')).toBe('xml');
    expect(languageOf('package.json')).toBe('json');
    expect(languageOf('Cargo.toml')).toBe('ini');
    expect(languageOf('Dockerfile')).toBe('dockerfile');
    expect(languageOf('.gitignore')).toBeNull();
    expect(languageOf('.env.local')).toBeNull();
    expect(languageOf('unknown.xyz')).toBeNull();
  });

  it('produces highlighted syntax html', () => {
    const tsCode = 'const greeting: string = "hello world";';
    const highlighted = highlightCode(tsCode, 'typescript');
    expect(highlighted).toContain('hljs-keyword');
    expect(highlighted).toContain('hljs-string');

    const plain = highlightCode('random text', null);
    expect(plain).toBe('random text');
  });

  it('cycles through open tabs including the graph forward and backward', () => {
    const ui = useUi.getState();
    ui.openEditorTab('alpha.ts');
    ui.openDiffTab({ path: 'beta.ts', staged: false });
    ui.openEditorTab('gamma.ts');

    expect(useUi.getState().activeCenterTabId).toBe('editor:gamma.ts');

    ui.cycleCenterTab(1);
    expect(useUi.getState().activeCenterTabId).toBe('graph');

    ui.cycleCenterTab(1);
    expect(useUi.getState().activeCenterTabId).toBe('editor:alpha.ts');

    ui.cycleCenterTab(1);
    expect(useUi.getState().activeCenterTabId).toBe('diff:wc:0:beta.ts');

    ui.cycleCenterTab(1);
    expect(useUi.getState().activeCenterTabId).toBe('editor:gamma.ts');

    ui.cycleCenterTab(-1);
    expect(useUi.getState().activeCenterTabId).toBe('diff:wc:0:beta.ts');

    ui.cycleCenterTab(-1);
    expect(useUi.getState().activeCenterTabId).toBe('editor:alpha.ts');

    ui.cycleCenterTab(-1);
    expect(useUi.getState().activeCenterTabId).toBe('graph');

    ui.cycleCenterTab(-1);
    expect(useUi.getState().activeCenterTabId).toBe('editor:gamma.ts');
  });

  it('handles cycling when no tabs are open safely', () => {
    const ui = useUi.getState();
    expect(ui.activeCenterTabId).toBe('graph');
    ui.cycleCenterTab(1);
    expect(useUi.getState().activeCenterTabId).toBe('graph');
    ui.cycleCenterTab(-1);
    expect(useUi.getState().activeCenterTabId).toBe('graph');
  });

  it('correctly matches ctrl+shift+tab backward and ctrl+tab forward', () => {
    const forwardEvt = {
      key: 'Tab',
      code: 'Tab',
      ctrlKey: true,
      shiftKey: false,
      altKey: false,
      metaKey: false,
    } as KeyboardEvent;

    const backwardEvt = {
      key: 'Tab',
      code: 'Tab',
      ctrlKey: true,
      shiftKey: true,
      altKey: false,
      metaKey: false,
    } as KeyboardEvent;

    const backwardLinuxGtkEvt = {
      key: 'BackTab',
      code: 'Tab',
      ctrlKey: true,
      shiftKey: true,
      altKey: false,
      metaKey: false,
    } as KeyboardEvent;

    expect(matches(forwardEvt, 'ctrl+tab')).toBe(true);
    expect(matches(forwardEvt, 'ctrl+shift+tab')).toBe(false);

    expect(matches(backwardEvt, 'ctrl+shift+tab')).toBe(true);
    expect(matches(backwardEvt, 'ctrl+tab')).toBe(false);

    expect(matches(backwardLinuxGtkEvt, 'ctrl+shift+tab')).toBe(true);
    expect(matches(backwardLinuxGtkEvt, 'ctrl+tab')).toBe(false);
  });
});
