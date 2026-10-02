import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { FileCode, GitBranch, History, MoreHorizontal, Pencil, Save, X } from 'lucide-react';
import {
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Hint,
  Kbd,
  Spinner,
  cn,
} from '@darkmagicstudios/design-system';
import { confirmDialog } from '@/components/confirm';
import { useEditorStore } from '@/features/editor/editorStore';
import { useUi, type CenterTab } from '@/features/ui/store';
import { modKey } from '@/shared/utils';
import { MenuShortcut } from '@/components/MenuShortcut';
import { ShortcutLabel } from '@/components/ShortcutLabel';

export const editorSaveAction = { current: null as (() => Promise<void>) | null };

export function CenterTabs({ saving = false }: { saving?: boolean }) {
  const tabs = useUi((s) => s.centerTabs);
  const activeTabId = useUi((s) => s.activeCenterTabId);
  const setActiveCenterTab = useUi((s) => s.setActiveCenterTab);
  const closeCenterTab = useUi((s) => s.closeCenterTab);
  const closeAllCenterTabs = useUi((s) => s.closeAllCenterTabs);
  const closeOtherCenterTabs = useUi((s) => s.closeOtherCenterTabs);
  const moveCenterTab = useUi((s) => s.moveCenterTab);
  const drafts = useEditorStore((s) => s.drafts);

  const [draggingTab, setDraggingTab] = useState<string | null>(null);
  const [dropTab, setDropTab] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ x: number; y: number; tab: CenterTab } | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const strip = stripRef.current;
    if (!strip || !activeTabId) return;
    strip
      .querySelector(`[data-center-tab-id="${CSS.escape(activeTabId)}"]`)
      ?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }, [activeTabId, tabs]);

  const closeWithCheck = (tab: CenterTab) => {
    if (tab.kind === 'editor' && tab.file) {
      const draft = drafts[tab.file];
      const isDirty = draft && draft.content !== draft.savedContent;
      if (isDirty) {
        void confirmDialog({
          title: 'Discard unsaved changes?',
          description: 'This file has unsaved edits. Close without saving?',
          path: tab.file,
          confirmLabel: 'Close without saving',
          destructive: true,
        }).then((ok) => {
          if (ok) {
            useEditorStore.getState().discardDraft(tab.file!);
            closeCenterTab(tab.id);
          }
        });
        return;
      }
    }
    closeCenterTab(tab.id);
  };

  const activeTab = tabs.find((t) => t.id === activeTabId);
  const activeIsEditor = activeTab?.kind === 'editor' && !!activeTab.file;
  const activeFile = activeTab?.file ?? '';
  const activeDraft = activeIsEditor ? drafts[activeFile] : undefined;
  const activeDirty = activeDraft ? activeDraft.content !== activeDraft.savedContent : false;

  const copyTabPath = (tab: CenterTab) => {
    const text = tab.file ?? tab.target?.path ?? '';
    if (!text) return;
    void navigator.clipboard.writeText(text);
    toast.success('Path copied');
  };

  return (
    <div className="glass-chrome flex h-9 shrink-0 items-end gap-0.5 border-b border-border-subtle px-2">
      <div
        ref={stripRef}
        className="scrollbar-none flex min-w-0 flex-1 items-end gap-0.5 overflow-x-auto"
        onWheel={(e) => {
          if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.currentTarget.scrollLeft += e.deltaY;
          }
        }}
      >
        <div
          role="tab"
          aria-selected={activeTabId === 'graph'}
          data-center-tab-id="graph"
          title="Git commit graph"
          onClick={() => setActiveCenterTab('graph')}
          className={cn(
            'group flex h-8 shrink-0 cursor-default items-center gap-1.5 rounded-t-md border border-b-0 px-3 text-xs transition-colors',
            activeTabId === 'graph'
              ? 'border-border-subtle bg-background/80 text-foreground backdrop-blur-xl'
              : 'border-transparent text-muted hover:bg-surface-raised/60 hover:text-foreground hover:backdrop-blur-md',
          )}
        >
          <GitBranch className={cn('size-3.5 shrink-0', activeTabId === 'graph' ? 'text-primary' : 'text-faint')} />
          <span>Graph</span>
        </div>

        {tabs.map((tab) => {
          const active = tab.id === activeTabId;
          const isEditor = tab.kind === 'editor' && !!tab.file;
          const draft = isEditor ? drafts[tab.file!] : undefined;
          const dirty = draft ? draft.content !== draft.savedContent : false;
          const fullPath = tab.file ?? tab.target?.path ?? '';

          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={active}
              data-center-tab-id={tab.id}
              title={fullPath}
              draggable
              onDragStart={(e) => {
                setDraggingTab(tab.id);
                e.dataTransfer.setData('text/gitmoire-center-tab', tab.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragEnd={() => {
                setDraggingTab(null);
                setDropTab(null);
              }}
              onDragOver={(e) => {
                if (draggingTab && draggingTab !== tab.id) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  setDropTab(tab.id);
                }
              }}
              onDragLeave={() => setDropTab((t) => (t === tab.id ? null : t))}
              onDrop={(e) => {
                e.preventDefault();
                const source = e.dataTransfer.getData('text/gitmoire-center-tab');
                setDraggingTab(null);
                setDropTab(null);
                if (source && source !== tab.id) moveCenterTab(source, tab.id);
              }}
              onClick={() => setActiveCenterTab(tab.id)}
              onAuxClick={(e) => {
                if (e.button === 1) closeWithCheck(tab);
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                setMenuPos({ x: e.clientX, y: e.clientY, tab });
              }}
              className={cn(
                'group flex h-8 min-w-0 max-w-56 shrink-0 cursor-default items-center gap-1.5 rounded-t-md border border-b-0 px-2.5 text-xs transition-colors',
                active
                  ? 'border-border-subtle bg-background/80 text-foreground backdrop-blur-xl'
                  : 'border-transparent text-muted hover:bg-surface-raised/60 hover:text-foreground hover:backdrop-blur-md',
                draggingTab === tab.id && 'opacity-40',
                dropTab === tab.id && 'ring-1 ring-inset ring-primary/60',
              )}
            >
              {tab.kind === 'editor' ? (
                <Pencil className={cn('size-3 shrink-0', active ? 'text-primary' : 'text-muted')} />
              ) : tab.kind === 'diff' ? (
                <FileCode className={cn('size-3.5 shrink-0', active ? 'text-primary' : 'text-muted')} />
              ) : (
                <History className={cn('size-3.5 shrink-0', active ? 'text-primary' : 'text-muted')} />
              )}

              <span className="min-w-0 truncate font-mono text-[11px]">{tab.title}</span>

              {dirty && (
                <span
                  className="size-1.5 shrink-0 rounded-full bg-primary"
                  aria-label="Unsaved changes"
                />
              )}

              {tab.kind === 'diff' && tab.target && (
                tab.target.oid ? (
                  <Badge tone="neutral" className="h-4 px-1 py-0 font-mono text-[9px] leading-3">
                    {tab.target.oid.slice(0, 6)}
                  </Badge>
                ) : (
                  <Badge
                    tone={tab.target.staged ? 'success' : 'info'}
                    className="h-4 px-1 py-0 text-[9px] leading-3"
                  >
                    {tab.target.staged ? 'staged' : 'unstaged'}
                  </Badge>
                )
              )}

              <button
                type="button"
                aria-label={`Close ${tab.title}`}
                className={cn(
                  'shrink-0 rounded-sm p-0.5 hover:bg-surface-overlay hover:text-foreground',
                  active ? 'text-muted' : 'text-transparent group-hover:text-muted',
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  closeWithCheck(tab);
                }}
              >
                <X className="size-3" />
              </button>
            </div>
          );
        })}
      </div>

      {menuPos && (
        <DropdownMenu open onOpenChange={(open) => !open && setMenuPos(null)}>
          <DropdownMenuTrigger asChild>
            <span
              className="pointer-events-none fixed"
              style={{ left: menuPos.x, top: menuPos.y }}
            />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-40">
            <DropdownMenuItem onClick={() => closeWithCheck(menuPos.tab)}>
              <ShortcutLabel text="Close tab" shortcutKey="c" />
              <MenuShortcut id="repo.close" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => closeOtherCenterTabs(menuPos.tab.id)}>
              Close <ShortcutLabel text="other tabs" shortcutKey="o" />
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => closeAllCenterTabs()}>
              Close <ShortcutLabel text="all tabs" shortcutKey="a" />
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => copyTabPath(menuPos.tab)}>
              <ShortcutLabel text="Copy path" shortcutKey="p" />
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}

      <div className="flex shrink-0 items-center gap-1.5 pb-1">
        {activeIsEditor && (
          <Hint
            label={
              <span className="flex items-center gap-1">
                Save <Kbd>{modKey()}</Kbd>
                <Kbd>S</Kbd>
              </span>
            }
          >
            <Button
              size="sm"
              disabled={!activeDirty || saving}
              className="h-7 px-2.5 text-xs"
              onClick={() => void editorSaveAction.current?.()}
            >
              {saving ? <Spinner className="size-3 text-primary-foreground" /> : <Save className="size-3" />}
              Save
            </Button>
          </Hint>
        )}

        <DropdownMenu>
          <Hint label="Tab options">
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" className="size-7" aria-label="Tab options">
                <MoreHorizontal className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
          </Hint>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuItem onClick={() => closeAllCenterTabs()}>
              Close <ShortcutLabel text="all tabs" shortcutKey="a" />
            </DropdownMenuItem>
            {activeTab && (
              <DropdownMenuItem onClick={() => closeOtherCenterTabs(activeTab.id)}>
                Close <ShortcutLabel text="other tabs" shortcutKey="o" />
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  );
}
