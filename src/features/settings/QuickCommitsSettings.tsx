import { useMemo, useRef, useState } from 'react';
import { Bookmark, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@darkmagicstudios/design-system';
import { useRepo } from '@/features/repository/store';
import { extractQuickCommitFields } from '@darkmagicstudios/core';
import {
  QUICK_COMMIT_MAX,
  effectiveQuickCommitsFor,
  useSettings,
  type ScopedQuickCommit,
} from './store';
import { Field, SettingCard, SettingEmpty } from './SettingCard';
import { useSettingsDialogRepo, useSettingsPickedRepo } from './settingsDialogRepo';

function QuickCommitEditor({
  initial,
  onSave,
  onClose,
}: {
  initial: ScopedQuickCommit;
  onSave: (summary: string, body: string) => void;
  onClose: () => void;
}) {
  const [summary, setSummary] = useState(initial.summary);
  const [body, setBody] = useState(initial.body);
  const valid = summary.trim().length > 0;
  const fields = extractQuickCommitFields(summary, body);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit quick commit</DialogTitle>
          <DialogDescription>
            Reusable summaries keep the commit box consistent across repositories.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Field label="Summary">
            <Input
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Fix the flaky checkout test"
              autoFocus
            />
          </Field>
          <Field label="Body" hint="optional">
            <Textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder="What changed and why"
              rows={3}
            />
          </Field>
          <p className="text-[11px] leading-relaxed text-faint">
            Use {"{{ticket}}"} for an input asked at apply time. Empty inputs drop their
            brackets. {"{{branch}}, {{author}}, {{date}}"} fill in automatically.
            {fields.length > 0 ? ` Inputs: ${fields.map((field) => `{{${field}}}`).join(', ')}` : ''}
          </p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!valid} onClick={() => onSave(summary.trim(), body.trim())}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function QuickCommitsCard({
  settingId = 'quick-commits',
  repositoryOnly = false,
}: {
  settingId?: string;
  repositoryOnly?: boolean;
}) {
  const { scope } = useSettingsDialogRepo();
  const picked = useSettingsPickedRepo();
  const openRepo = useRepo((s) => s.repo);
  const globalCommits = useSettings((s) => s.quickCommits);
  const repoMap = useSettings((s) => s.repoQuickCommits);
  const mainPath =
    scope === 'repository' ? (picked?.path ?? null) : repositoryOnly ? null : (openRepo?.mainPath ?? openRepo?.path ?? null);
  const repoName = scope === 'repository' ? (picked?.name ?? null) : openRepo?.name ?? null;
  const repoList = mainPath ? (repoMap[mainPath] ?? []) : [];
  const customized = repoList.length > 0;
  const commits = useMemo(() => {
    if (scope === 'repository' && mainPath) {
      return effectiveQuickCommitsFor(globalCommits, repoMap, mainPath).filter((entry) => entry.scope === 'repo');
    }
    if (repositoryOnly) return [];
    return scope === 'global'
      ? globalCommits.map((commit) => ({ ...commit, scope: 'global' as const }))
      : effectiveQuickCommitsFor(globalCommits, repoMap, mainPath);
  }, [globalCommits, mainPath, repoMap, repositoryOnly, scope]);

  const [summary, setSummary] = useState('');
  const [body, setBody] = useState('');
  const [commitScope, setCommitScope] = useState<'global' | 'repo'>(repositoryOnly || scope === 'repository' ? 'repo' : 'global');
  const [editing, setEditing] = useState<ScopedQuickCommit | null>(null);
  const summaryRef = useRef<HTMLInputElement>(null);

  const targetList = commitScope === 'repo' && mainPath ? repoList : globalCommits;
  const canAdd = summary.trim().length > 0 && targetList.length < QUICK_COMMIT_MAX;

  const add = () => {
    const trimmed = summary.trim();
    if (!trimmed || targetList.length >= QUICK_COMMIT_MAX) return;
    useSettings
      .getState()
      .addQuickCommit(trimmed, body.trim(), commitScope === 'repo' ? mainPath : null);
    setSummary('');
    setBody('');
  };

  const saveEdit = (nextSummary: string, nextBody: string) => {
    if (!editing) return;
    useSettings
      .getState()
      .updateQuickCommit(
        editing.id,
        { summary: nextSummary, body: nextBody },
        editing.scope === 'repo' ? mainPath : null,
      );
    setEditing(null);
  };

  const remove = (commit: ScopedQuickCommit) => {
    useSettings
      .getState()
      .removeQuickCommit(commit.id, commit.scope === 'repo' ? mainPath : null);
  };

  const customizeForRepo = () => {
    setCommitScope('repo');
    requestAnimationFrame(() => summaryRef.current?.focus());
  };

  const resetToDefault = () => {
    if (mainPath) useSettings.getState().setRepoQuickCommits(mainPath, null);
  };

  return (
    <SettingCard
      settingId={settingId}
      title="Quick commits"
      description="Reusable summaries saved from the commit box. Global entries appear in every repository. Use {{name}} for inputs asked when the quick commit is applied."
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-4 rounded-md border border-border-subtle bg-surface-raised/40 px-2.5 py-1.5">
          <span className="flex min-w-0 items-center gap-2 text-xs text-muted">
            <span className="truncate">
              {repoName && (commitScope === 'repo' || scope === 'repository')
                ? `Quick commits for ${repoName}`
                : 'Default quick commits'}
            </span>
            {mainPath && (scope === 'repository' || commitScope === 'repo') && (
              <Badge tone={customized ? 'primary' : 'neutral'}>
                {customized ? 'Customized' : 'Inherited'}
              </Badge>
            )}
          </span>
          {mainPath && scope === 'repository' ? (
            customized ? (
              <Button variant="ghost" size="sm" onClick={resetToDefault}>
                Reset to default
              </Button>
            ) : (
              <Button variant="ghost" size="sm" onClick={customizeForRepo}>
                Customize for this repo
              </Button>
            )
          ) : (
            <span className="shrink-0 text-[11px] text-faint">Default for new repositories</span>
          )}
        </div>
        {!mainPath || customized ? null : (
          <p className="text-[11px] leading-relaxed text-faint">
            Showing the global list. Customize for this repo to save entries that only appear here.
          </p>
        )}

        {commits.length === 0 ? (
          <SettingEmpty
            icon={<Bookmark className="size-4" />}
            title="No quick commits yet"
            description="Save one from the commit box, or add it here. Applying one stages everything and commits immediately."
          />
        ) : (
          <div className="flex flex-col divide-y divide-border-subtle rounded-lg border border-border-subtle">
            {commits.map((commit: ScopedQuickCommit) => (
              <div key={`${commit.scope}:${commit.id}`} className="flex items-center gap-3 px-3 py-2">
                <span className="min-w-0 flex-1 leading-tight">
                  <span className="block truncate text-sm text-foreground" title={commit.summary}>
                    {commit.summary}
                  </span>
                  {commit.body ? (
                    <span className="block truncate text-[11px] text-faint" title={commit.body}>
                      {commit.body}
                    </span>
                  ) : null}
                  {(() => {
                    const fields = extractQuickCommitFields(commit.summary, commit.body);
                    return fields.length > 0 ? (
                      <span className="block truncate font-mono text-[11px] text-primary">
                        {fields.map((field) => `{{${field}}}`).join(' ')}
                      </span>
                    ) : null;
                  })()}
                </span>
                {commit.usageCount > 0 && (
                  <span className="shrink-0 text-[11px] text-faint">
                    Used {commit.usageCount}×
                  </span>
                )}
                <Badge tone={commit.scope === 'repo' ? 'primary' : 'neutral'}>
                  {commit.scope === 'repo' ? 'Repo' : 'Global'}
                </Badge>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Edit ${commit.summary}`}
                  onClick={() => setEditing(commit)}
                >
                  <Pencil className="size-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Delete ${commit.summary}`}
                  onClick={() => remove(commit)}
                >
                  <Trash2 className="size-3.5 text-danger" />
                </Button>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-3 border-t border-border-subtle pt-3 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <Field label="Summary">
              <Input
                ref={summaryRef}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') add();
                }}
                placeholder="Fix the flaky checkout test"
              />
            </Field>
          </div>
          <div className="min-w-0 flex-1">
            <Field label="Body" hint="optional">
              <Input
                value={body}
                onChange={(e) => setBody(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') add();
                }}
                placeholder="What changed and why"
              />
            </Field>
          </div>
          {scope === 'global' && openRepo && !repositoryOnly && (
            <Field label="Save to">
              <Select value={commitScope} onValueChange={(value) => setCommitScope(value as 'global' | 'repo')}>
                <SelectTrigger className="h-9 w-32">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="global">Global</SelectItem>
                  <SelectItem value="repo">This repo</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          )}
          <Button variant="secondary" onClick={add} disabled={!canAdd}>
            <Plus className="size-3.5" /> Add
          </Button>
        </div>
        <p className="text-[11px] leading-relaxed text-faint">
          Up to {QUICK_COMMIT_MAX} global and {QUICK_COMMIT_MAX} per repository.
        </p>
      </div>

      {editing && (
        <QuickCommitEditor
          initial={editing}
          onSave={saveEdit}
          onClose={() => setEditing(null)}
        />
      )}
    </SettingCard>
  );
}

