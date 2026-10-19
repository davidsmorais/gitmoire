import { useMemo, useState } from 'react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '@darkmagicstudios/design-system';
import { extractQuickCommitFields, fillQuickCommit } from '@darkmagicstudios/core';
import type { ScopedQuickCommit } from '@/features/settings/store';

interface QuickCommitFillDialogProps {
  item: ScopedQuickCommit;
  initialValues: Record<string, string>;
  history: Record<string, string[]>;
  onClose: () => void;
  onSubmit: (values: Record<string, string>) => void;
}

export function QuickCommitFillDialog({
  item,
  initialValues,
  history,
  onClose,
  onSubmit,
}: QuickCommitFillDialogProps) {
  const fields = useMemo(
    () => extractQuickCommitFields(item.summary, item.body),
    [item.summary, item.body],
  );
  const [values, setValues] = useState<Record<string, string>>(initialValues);
  const preview = useMemo(
    () => fillQuickCommit(item.summary, item.body, values),
    [item.summary, item.body, values],
  );
  const valid = preview.summary.trim().length > 0;

  const setField = (field: string, value: string) =>
    setValues((current) => ({ ...current, [field]: value }));

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{item.summary.replace(/\{\{\s*([A-Za-z0-9_][A-Za-z0-9_.-]*)\s*\}\}/g, '($1)').slice(0, 80) || 'Fill quick commit'}</DialogTitle>
          <DialogDescription>
            Fill the optional inputs, then commit. Empty inputs drop their brackets.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (valid) onSubmit(values);
          }}
          className="flex flex-col gap-3"
        >
          {fields.map((field, index) => (
            <label key={field} className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-muted">{field}</span>
              <Input
                value={values[field] ?? ''}
                onChange={(e) => setField(field, e.target.value)}
                placeholder={`Enter ${field} (optional)`}
                autoFocus={index === 0}
                list={`quick-commit-field-${field}`}
                className="h-9 font-mono text-xs"
              />
              <datalist id={`quick-commit-field-${field}`}>
                {(history[field] ?? []).map((entry) => (
                  <option key={entry} value={entry} />
                ))}
              </datalist>
            </label>
          ))}
          <div className="flex flex-col gap-1 rounded-md border border-border-subtle bg-surface-raised/40 px-2.5 py-2">
            <span className="text-[11px] font-medium uppercase tracking-wide text-faint">Preview</span>
            <span className="break-words font-mono text-xs text-foreground">
              {preview.summary || 'Empty summary — fill an input'}
            </span>
            {preview.body && (
              <span className="break-words font-mono text-[11px] text-muted">{preview.body}</span>
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={!valid}>
              Commit
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
