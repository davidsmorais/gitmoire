import { failToast } from '@/shared/copy';
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { toast } from 'sonner';
import { Code2, Eye, Search } from 'lucide-react';
import { Badge, Button, Hint, Kbd, Spinner } from '@darkmagicstudios/design-system';
import { ipc, openExternal } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { useUi } from '@/features/ui/store';
import { confirmDialog } from '@/components/confirm';
import { useEditorStore } from './editorStore';
import { editorSaveAction } from '@/components/CenterTabs';
import { highlightCode, languageOf } from '@/shared/highlight';
import { basename, modKey } from '@/shared/utils';
import { useShortcuts } from '@/shared/useShortcuts';
import { isMarkdownFile, renderMarkdown } from './markdown';
import { useEditorFind } from './editorFind';

export const editorCloseShortcut = { current: null as (() => void) | null };

const editorFontStyles: React.CSSProperties = {
  fontFamily: 'var(--font-mono, ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace)',
  fontSize: '12px',
  lineHeight: '20px',
  letterSpacing: '0px',
  tabSize: 2,
  whiteSpace: 'pre',
  boxSizing: 'border-box',
};

export function EditorPanel({
  file,
  repoPath,
  onClose,
  onSaved,
}: {
  file: string;
  repoPath?: string | null;
  onClose?: () => void;
  onSaved?: () => void;
}) {
  const repo = useRepo((s) => s.repo);
  const refreshStatus = useRepo((s) => s.refreshStatus);
  const closeCenterTab = useUi((s) => s.closeCenterTab);
  const centerTabs = useUi((s) => s.centerTabs);
  const draftKey = repoPath ? `${repoPath}\u0000${file}` : file;
  const draft = useEditorStore((s) => s.drafts[draftKey]);
  const initDraft = useEditorStore((s) => s.initDraft);
  const setDraft = useEditorStore((s) => s.setDraft);
  const setSaved = useEditorStore((s) => s.setSaved);
  const discardDraft = useEditorStore((s) => s.discardDraft);

  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(draft === undefined);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [preview, setPreview] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);

  const path = repoPath ?? repo?.path ?? '';
  const content = draft ? draft.content : null;
  const dirty = draft ? draft.content !== draft.savedContent : false;
  const markdown = useMemo(() => isMarkdownFile(file), [file]);
  const editorFindEnabled = !(markdown && preview);
  const { findBar, highlightLayer, openFind, findOpen, closeFind } = useEditorFind(
    content,
    textareaRef,
    editorFindEnabled,
  );
  const openFindRef = useRef(openFind);
  openFindRef.current = openFind;
  const closeFindRef = useRef(closeFind);
  closeFindRef.current = closeFind;

  useShortcuts(
    useMemo(
      () => [{ id: 'editor.find', handler: () => openFindRef.current(), allowInInput: true }],
      [],
    ),
  );
  const previewHtml = useMemo(
    () => (markdown && preview && content !== null ? renderMarkdown(content) : ''),
    [markdown, preview, content],
  );

  useEffect(() => {
    setPreview(false);
  }, [file]);

  const currentTab = centerTabs.find((t) => t.kind === 'editor' && t.file === file);
  const currentTabId = currentTab?.id ?? `editor:${file}`;

  useEffect(() => {
    if (draft !== undefined) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    void ipc
      .readFile(path, file)
      .then((text) => {
        if (!cancelled) {
          initDraft(draftKey, text);
          setLoading(false);
        }
      })
      .catch((error) => {
        toast.error(`Could not open ${file}: ${(error as { message?: string }).message ?? error}`);
        if (onClose) onClose();
        else closeCenterTab(currentTabId);
      });
    return () => {
      cancelled = true;
    };
  }, [path, file, draft, draftKey, initDraft, closeCenterTab, currentTabId, onClose]);

  const save = async () => {
    if (content === null || saving) return;
    setSaving(true);
    try {
      await ipc.writeFile(path, file, content);
      setSaved(draftKey, content);
      toast.success(`${basename(file)} saved`);
      if (useRepo.getState().repo?.path === path) await refreshStatus();
      onSaved?.();
    } catch (error) {
      failToast('Save', error);
    } finally {
      setSaving(false);
    }
  };

  const requestClose = () => {
    if (!dirty) {
      if (onClose) onClose();
      else closeCenterTab(currentTabId);
      return;
    }
    void confirmDialog({
      title: 'Discard unsaved changes?',
      description: 'This file has unsaved edits. Close without saving?',
      path: file,
      confirmLabel: 'Close without saving',
      destructive: true,
    }).then((ok) => {
      if (!ok) return;
      discardDraft(draftKey);
      if (onClose) onClose();
      else closeCenterTab(currentTabId);
    });
  };

  useEffect(() => {
    editorCloseShortcut.current = requestClose;
    editorSaveAction.current = save;
    return () => {
      if (editorCloseShortcut.current === requestClose) {
        editorCloseShortcut.current = null;
      }
      if (editorSaveAction.current === save) {
        editorSaveAction.current = null;
      }
    };
  });

  const language = useMemo(() => languageOf(file, content?.split('\n', 1)[0]), [file, content]);
  const highlighted = useMemo(
    () => highlightCode(content ?? '', language),
    [content, language],
  );

  const lines = useMemo(() => {
    if (content === null) return [1];
    const count = content.split('\n').length;
    return Array.from({ length: Math.max(1, count) }, (_, i) => i + 1);
  }, [content]);

  const handleScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  const updateCursor = (target: HTMLTextAreaElement) => {
    const { selectionStart, value } = target;
    const before = value.slice(0, selectionStart);
    const line = before.split('\n').length;
    const lastNl = before.lastIndexOf('\n');
    const col = selectionStart - (lastNl >= 0 ? lastNl : -1);
    setCursor({ line, col });
  };

  const gutterWidth =
    lines.length > 9999 ? 'w-16' : lines.length > 999 ? 'w-14' : lines.length > 99 ? 'w-12' : 'w-10';

  const openPreviewLink = (event: React.MouseEvent) => {
    const anchor = (event.target as HTMLElement).closest?.('a[data-md-link]') as HTMLAnchorElement | null;
    if (!anchor) return;
    event.preventDefault();
    const href = anchor.getAttribute('href') ?? '';
    if (/^(https?:\/\/|mailto:)/i.test(href)) void openExternal(href);
  };

  return (
    <motion.section
      className="flex h-full flex-col bg-background"
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.15, ease: [0.16, 1, 0.3, 1] }}
      aria-label={`Editing ${file}`}
    >
      {markdown && !loading && content !== null && (
        <div className="relative flex h-9 shrink-0 items-center gap-2 border-b border-border-subtle bg-surface/30 px-3">
          <Badge
            tone={preview ? 'primary' : 'neutral'}
            role="button"
            tabIndex={0}
            aria-pressed={preview}
            aria-label={preview ? 'Show raw markdown' : 'Preview markdown'}
            title={preview ? 'Show raw markdown' : 'Preview markdown'}
            className="cursor-pointer select-none hover:border-primary/50 hover:text-foreground"
            onClick={() => setPreview((on) => !on)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setPreview((on) => !on);
              }
            }}
          >
            {preview ? <Code2 /> : <Eye />}
            {preview ? 'Raw Markdown' : 'Preview Markdown'}
          </Badge>
          {preview && dirty && (
            <span className="text-[11px] text-muted">Showing unsaved edits</span>
          )}
          <div className="ml-auto flex items-center gap-1">
            <Hint
              label={
                <span className="flex items-center gap-1">
                  Find in file <Kbd>{modKey()}F</Kbd>
                </span>
              }
            >
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Find in file"
                className={findOpen ? 'bg-surface-raised text-primary' : undefined}
                onClick={openFind}
              >
                <Search className="size-3.5" />
              </Button>
            </Hint>
          </div>
        </div>
      )}
      {loading || content === null ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner className="size-5 text-primary" />
        </div>
      ) : markdown && preview ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4" onClick={openPreviewLink}>
          <div
            className="mx-auto min-w-0 max-w-2xl font-sans text-foreground [overflow-wrap:anywhere]"
            dangerouslySetInnerHTML={{ __html: previewHtml }}
          />
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1" data-editor-pane>
          {findBar}
          <div
            ref={gutterRef}
            aria-hidden="true"
            className={`scrollbar-none shrink-0 select-none overflow-hidden border-r border-border-subtle bg-surface/30 py-3 pr-2.5 text-right text-muted/40 transition-[width] ${gutterWidth}`}
            style={editorFontStyles}
          >
            {lines.map((num) => (
              <div key={num}>{num}</div>
            ))}
          </div>

          <div className="relative min-h-0 flex-1 overflow-hidden">
            {highlightLayer}
            <pre
              ref={preRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 m-0 overflow-hidden p-3 select-none"
              style={editorFontStyles}
            >
              <code
                className={language ? `language-${language}` : undefined}
                dangerouslySetInnerHTML={{
                  __html: highlighted + (content.endsWith('\n') ? '\n\u200B' : ''),
                }}
              />
            </pre>

            <textarea
              ref={textareaRef}
              value={content}
              onChange={(e) => {
                setDraft(draftKey, e.target.value);
                updateCursor(e.target);
              }}
              onScroll={handleScroll}
              onClick={(e) => updateCursor(e.currentTarget)}
              onKeyUp={(e) => updateCursor(e.currentTarget)}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              autoCorrect="off"
              autoFocus
              aria-label={`Contents of ${file}`}
              className="absolute inset-0 m-0 resize-none overflow-auto bg-transparent p-3 text-transparent caret-foreground selection:bg-primary/25 focus:outline-none"
              style={editorFontStyles}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
                  e.preventDefault();
                  void save();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  if (findOpen) closeFindRef.current();
                  else requestClose();
                } else if (
                  e.key === 'Tab' ||
                  e.key === 'BackTab' ||
                  e.key === 'ISO_Left_Tab' ||
                  e.code === 'Tab'
                ) {
                  if (e.ctrlKey || e.metaKey) {
                    e.preventDefault();
                    const isBackward =
                      e.shiftKey ||
                      e.key === 'BackTab' ||
                      e.key === 'ISO_Left_Tab';
                    useUi.getState().cycleCenterTab(isBackward ? -1 : 1);
                    return;
                  }
                  e.preventDefault();
                  const el = e.currentTarget;
                  const { selectionStart, selectionEnd, value } = el;
                  if (e.shiftKey) {
                    const before = value.slice(0, selectionStart);
                    const lastNl = before.lastIndexOf('\n');
                    const lineStart = lastNl >= 0 ? lastNl + 1 : 0;
                    if (value.startsWith('  ', lineStart)) {
                      const next = value.slice(0, lineStart) + value.slice(lineStart + 2);
                      setDraft(draftKey, next);
                      requestAnimationFrame(() => {
                        el.selectionStart = Math.max(lineStart, selectionStart - 2);
                        el.selectionEnd = Math.max(lineStart, selectionEnd - 2);
                        updateCursor(el);
                      });
                    }
                  } else {
                    const tabStr = '  ';
                    const next = `${value.slice(0, selectionStart)}${tabStr}${value.slice(selectionEnd)}`;
                    setDraft(draftKey, next);
                    requestAnimationFrame(() => {
                      el.selectionStart = el.selectionEnd = selectionStart + tabStr.length;
                      updateCursor(el);
                    });
                  }
                }
              }}
            />
          </div>
        </div>
      )}

      <div className="flex h-6 shrink-0 items-center justify-between border-t border-border-subtle bg-surface/50 px-3 font-mono text-[10px] text-muted">
        <div className="flex items-center gap-3">
          <span>
            Ln {cursor.line}, Col {cursor.col}
          </span>
          <span>{lines.length} lines</span>
        </div>
        <div className="flex items-center gap-3">
          <span>{language ? language.toUpperCase() : 'PLAIN TEXT'}</span>
          <span>UTF-8</span>
          <span>Spaces: 2</span>
        </div>
      </div>
    </motion.section>
  );
}
