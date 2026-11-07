import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { ClipboardPaste, FileUp } from 'lucide-react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Textarea,
} from '@darkmagicstudios/design-system';
import type { PatchSummary } from '@darkmagicstudios/core';
import { ipc, pickFile } from '@/core/ipc';
import { failToast } from '@/shared/copy';
import { useRepo } from '@/features/repository/store';
import { usePatch } from './store';

export function ApplyPatchDialog({ onDone }: { onDone: () => Promise<void> | void }) {
  const open = usePatch((s) => s.open);
  const initialText = usePatch((s) => s.initialText);
  const close = usePatch((s) => s.closeDialog);
  const path = useRepo((s) => s.repo?.path ?? '');
  const [text, setText] = useState('');
  const [summary, setSummary] = useState<PatchSummary | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  useEffect(() => {
    if (open) setText(initialText);
  }, [open, initialText]);

  useEffect(() => {
    if (!open || !path) return;
    const mine = ++seq.current;
    if (!text.trim()) {
      setSummary(null);
      setProblem(null);
      return;
    }
    const timer = window.setTimeout(() => {
      ipc
        .patchInspect(path, text)
        .then((result) => {
          if (seq.current !== mine) return;
          setSummary(result);
          setProblem(null);
        })
        .catch((error) => {
          if (seq.current !== mine) return;
          setSummary(null);
          setProblem((error as { message?: string }).message ?? String(error));
        });
    }, 250);
    return () => window.clearTimeout(timer);
  }, [open, path, text]);

  const pasteFromClipboard = async () => {
    try {
      setText(await navigator.clipboard.readText());
    } catch {
      toast.error('Could not read the clipboard — paste into the box instead');
    }
  };

  const loadFile = async () => {
    const picked = await pickFile('Choose a patch file');
    if (!picked) return;
    try {
      setText(await ipc.readFile(path, picked));
    } catch (error) {
      failToast('Read patch', error);
    }
  };

  const apply = async () => {
    setBusy(true);
    try {
      const result = await ipc.patchApply(path, text);
      toast.success(`Applied patch — ${result.files.length} ${result.files.length === 1 ? 'file' : 'files'} staged`);
      close();
      await onDone();
    } catch (error) {
      failToast('Apply patch', error);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && close()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Apply patch</DialogTitle>
          <DialogDescription>
            Paste a patch or load a file. It is applied to the working tree and index with a three-way merge, so
            conflicts show up as usual.
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => void pasteFromClipboard()}>
            <ClipboardPaste /> Paste from clipboard
          </Button>
          <Button variant="outline" size="sm" onClick={() => void loadFile()}>
            <FileUp /> Load file…
          </Button>
        </div>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="diff --git a/file b/file …"
          aria-label="Patch text"
          spellCheck={false}
          className="h-56 resize-none font-mono text-xs"
        />
        {summary && (
          <ul className="max-h-32 overflow-y-auto rounded-md border border-border-subtle text-xs">
            {summary.files.map((file) => (
              <li key={file.path} className="flex items-center gap-2 px-3 py-1">
                <span className="min-w-0 flex-1 truncate font-mono">{file.path}</span>
                <span className="text-success">+{file.additions ?? '?'}</span>
                <span className="text-danger">−{file.deletions ?? '?'}</span>
              </li>
            ))}
          </ul>
        )}
        {problem && text.trim() && <p className="break-words text-xs text-danger">{problem}</p>}
        <DialogFooter>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button disabled={!summary || busy} onClick={() => void apply()}>
            {summary ? `Apply ${summary.files.length} ${summary.files.length === 1 ? 'file' : 'files'}` : 'Apply'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
