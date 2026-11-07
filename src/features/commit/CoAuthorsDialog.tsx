import { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@darkmagicstudios/design-system';
import { collectAuthorCandidates, type CoAuthor } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { useGraph } from '@/features/graph/store';
import { useCommitDraft } from './draftStore';

interface CoAuthorsDialogProps {
  repoPath: string;
  selected: CoAuthor[];
  onClose: () => void;
  onApply: (authors: CoAuthor[]) => void;
}

const keyOf = (author: CoAuthor) => author.email.toLowerCase();

export function CoAuthorsDialog({ repoPath, selected, onClose, onApply }: CoAuthorsDialogProps) {
  const commits = useGraph((s) => s.commits);
  const recent = useCommitDraft((s) => s.recentCoAuthors);
  const [myEmail, setMyEmail] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<Map<string, CoAuthor>>(
    () => new Map(selected.map((author) => [keyOf(author), author])),
  );

  useEffect(() => {
    let live = true;
    void ipc
      .configGet(repoPath, 'user.email')
      .then((email) => live && setMyEmail(email))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [repoPath]);

  const candidates = useMemo(() => {
    const base = collectAuthorCandidates(commits, { excludeEmail: myEmail, recent });
    const known = new Set(base.map((c) => keyOf(c)));
    const extra = selected.filter((author) => !known.has(keyOf(author))).map((a) => ({ ...a, count: 0 }));
    return [...extra, ...base];
  }, [commits, myEmail, recent, selected]);

  const needle = query.trim().toLowerCase();
  const visible = needle
    ? candidates.filter((c) => c.name.toLowerCase().includes(needle) || c.email.toLowerCase().includes(needle))
    : candidates;

  const toggle = (author: CoAuthor) =>
    setPicked((current) => {
      const next = new Map(current);
      if (next.has(keyOf(author))) next.delete(keyOf(author));
      else next.set(keyOf(author), { name: author.name, email: author.email });
      return next;
    });

  const typed = /^\s*(.+?)\s*<([^<>\s]+@[^<>\s]+)>\s*$/.exec(query);
  const addTyped = () => {
    if (!typed) return;
    toggle({ name: typed[1], email: typed[2] });
    setQuery('');
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Co-authors</DialogTitle>
          <DialogDescription>
            Adds Co-authored-by trailers to the commit description. Type Name &lt;email&gt; and press Enter to add
            someone new.
          </DialogDescription>
        </DialogHeader>
        <Input
          autoFocus
          value={query}
          placeholder="Search authors in this history"
          aria-label="Search co-authors"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            if (typed) addTyped();
            else onApply([...picked.values()]);
          }}
        />
        <ul className="max-h-72 overflow-y-auto rounded-md border border-border-subtle">
          {visible.length === 0 && <li className="px-3 py-4 text-center text-sm text-faint">No matching authors.</li>}
          {visible.map((author) => (
            <li key={keyOf(author)}>
              <label className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-surface-raised">
                <Checkbox checked={picked.has(keyOf(author))} onCheckedChange={() => toggle(author)} />
                <span className="min-w-0 flex-1 truncate">{author.name}</span>
                <span className="max-w-48 truncate font-mono text-xs text-faint">{author.email}</span>
              </label>
            </li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => onApply([...picked.values()])}>
            {picked.size === 0 ? 'Remove co-authors' : `Apply ${picked.size}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
