import { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, Pencil, Plus, Play, Trash2, Zap } from 'lucide-react';
import {
  Badge,
  Button,
  Checkbox,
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
} from '@darkmagicstudios/design-system';
import { useRepo } from '@/features/repository/store';
import {
  CUSTOM_ACTION_MAX,
  splitCommandLine,
  useSettings,
  type ActionCwdMode,
  type ActionRunIn,
  type CustomAction,
} from '@/features/settings/store';
import { SettingCard, SettingEmpty, Field } from '@/features/settings/SettingCard';
import { runCustomAction } from './run';

import { SUMMON_SHORTCUT_CHOICES, summonShortcutLabel } from '@/shared/summonShortcut';

const SHORTCUT_CHOICES = SUMMON_SHORTCUT_CHOICES;

function blankAction(): CustomAction {
  return {
    id: crypto.randomUUID(),
    label: '',
    command: '',
    args: [],
    cwdMode: 'repo',
    runIn: 'terminal',
    confirm: false,
    icon: '',
    shortcut: '',
  };
}

function ActionRow({
  action,
  onEdit,
  onDelete,
  onMove,
  onTest,
}: {
  action: CustomAction;
  onEdit: () => void;
  onDelete: () => void;
  onMove: (direction: -1 | 1) => void;
  onTest: () => void;
}) {
  return (
    <div className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm text-foreground" title={action.label}>
          {action.label}
        </span>
        <span className="block truncate font-mono text-[11px] text-muted" title={action.command}>
          {[action.command, ...action.args].join(' ')}
        </span>
      </span>
      <Badge tone="neutral">{action.runIn}</Badge>
      <Badge tone="neutral">{action.cwdMode}</Badge>
      {action.confirm && <Badge tone="danger">confirm</Badge>}
      <Button variant="ghost" size="icon-sm" aria-label={`Run ${action.label}`} onClick={onTest}>
        <Play className="size-3.5" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Move ${action.label} up`} onClick={() => onMove(-1)}>
        <ChevronUp className="size-3.5" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Move ${action.label} down`} onClick={() => onMove(1)}>
        <ChevronDown className="size-3.5" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Edit ${action.label}`} onClick={onEdit}>
        <Pencil className="size-3.5" />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label={`Delete ${action.label}`} onClick={onDelete}>
        <Trash2 className="size-3.5 text-danger" />
      </Button>
    </div>
  );
}

function ActionEditor({
  initial,
  onSave,
  onClose,
}: {
  initial: CustomAction;
  onSave: (action: CustomAction) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<CustomAction>(initial);
  const update = (patch: Partial<CustomAction>) => setDraft((current) => ({ ...current, ...patch }));
  const valid = draft.label.trim().length > 0 && draft.command.trim().length > 0;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg" data-action-editor>
        <DialogHeader>
          <DialogTitle>{initial.label ? 'Edit command' : 'New command'}</DialogTitle>
          <DialogDescription>
            Terminal commands open a new terminal tab. Background commands run without a shell — unrecognised {'{'}tokens{'}'} are left as-is.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <Field label="Label">
            <Input value={draft.label} onChange={(e) => update({ label: e.target.value })} autoFocus />
          </Field>
          <Field label="Command">
            <Input
              value={draft.command}
              placeholder="npm"
              className="font-mono"
              onChange={(e) => update({ command: e.target.value })}
            />
          </Field>
          <Field label="Arguments" hint="Space separated. {repo} {branch} {sha} {file} are expanded.">
            <Input
              value={draft.args.join(' ')}
              placeholder="run {branch}"
              className="font-mono"
              onChange={(e) => update({ args: splitCommandLine(e.target.value) })}
            />
          </Field>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex items-center gap-2 text-xs text-muted">
              <span>Run in</span>
              <Select value={draft.runIn} onValueChange={(value) => update({ runIn: value as ActionRunIn })}>
                <SelectTrigger className="h-7 w-32 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="terminal">Terminal</SelectItem>
                  <SelectItem value="background">Background</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <label className="flex items-center gap-2 text-xs text-muted">
              <span>Folder</span>
              <Select value={draft.cwdMode} onValueChange={(value) => update({ cwdMode: value as ActionCwdMode })}>
                <SelectTrigger className="h-7 w-32 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="repo">Main repo</SelectItem>
                  <SelectItem value="worktree">This checkout</SelectItem>
                </SelectContent>
              </Select>
            </label>
            <label className="flex items-center gap-2 text-xs text-muted">
              <span>Shortcut</span>
              <Select value={draft.shortcut || '__none'} onValueChange={(value) => update({ shortcut: value === '__none' ? '' : value })}>
                <SelectTrigger className="h-7 w-32 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {SHORTCUT_CHOICES.map((choice) => (
                    <SelectItem key={choice || '__none'} value={choice || '__none'}>
                      {summonShortcutLabel(choice)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs text-muted">
              <Checkbox checked={draft.confirm} onCheckedChange={(value) => update({ confirm: value === true })} />
              Ask before running
            </label>
          </div>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={!valid} onClick={() => onSave(draft)}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ActionsSettings() {
  const repo = useRepo((s) => s.repo);
  const globalActions = useSettings((s) => s.customActions);
  const repoCustomActions = useSettings((s) => s.repoCustomActions);
  const addCustomAction = useSettings((s) => s.addCustomAction);
  const updateCustomAction = useSettings((s) => s.updateCustomAction);
  const removeCustomAction = useSettings((s) => s.removeCustomAction);
  const setRepoCustomActions = useSettings((s) => s.setRepoCustomActions);
  const mainPath = repo?.mainPath ?? repo?.path ?? null;
  const overridden = mainPath ? Object.prototype.hasOwnProperty.call(repoCustomActions, mainPath) : false;
  const repoActions = overridden && mainPath ? repoCustomActions[mainPath] ?? [] : [];
  const [editing, setEditing] = useState<{ scope: 'global' | 'repo'; action: CustomAction } | null>(null);

  const save = (action: CustomAction) => {
    if (!editing) return;
    if (editing.scope === 'global') {
      if (globalActions.some((entry) => entry.id === action.id)) updateCustomAction(action.id, action);
      else addCustomAction(action);
    } else if (mainPath) {
      const next = repoActions.some((entry) => entry.id === action.id)
        ? repoActions.map((entry) => (entry.id === action.id ? action : entry))
        : [...repoActions, action];
      setRepoCustomActions(mainPath, next);
    }
    setEditing(null);
  };

  const move = (scope: 'global' | 'repo', action: CustomAction, direction: -1 | 1) => {
    const list = scope === 'repo' ? repoActions : globalActions;
    const index = list.findIndex((entry) => entry.id === action.id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= list.length) return;
    const next = [...list];
    [next[index], next[target]] = [next[target], next[index]];
    if (scope === 'global') useSettings.setState({ customActions: next.slice(0, CUSTOM_ACTION_MAX) });
    else if (mainPath) setRepoCustomActions(mainPath, next);
  };

  const remove = (scope: 'global' | 'repo', action: CustomAction) => {
    if (scope === 'global') removeCustomAction(action.id);
    else if (mainPath) setRepoCustomActions(mainPath, repoActions.filter((entry) => entry.id !== action.id));
  };

  const listHeader = useMemo(
    () =>
      `Listed newest last — up to ${CUSTOM_ACTION_MAX}. ${
        repo ? 'Global actions appear in every repository.' : ''
      }`,
    [repo],
  );

  return (
    <div className="flex flex-col gap-4">
      <SettingCard title="Global commands" description={listHeader}>
        {globalActions.length === 0 ? (
          <SettingEmpty
            icon={<Zap className="size-5" />}
            title="No global commands"
            description="Add a command that opens a terminal tab or runs in the background from the palette."
          />
        ) : (
          <div className="flex flex-col divide-y divide-border-subtle">
            {globalActions.map((action) => (
              <ActionRow
                key={action.id}
                action={action}
                onEdit={() => setEditing({ scope: 'global', action })}
                onDelete={() => remove('global', action)}
                onMove={(direction) => move('global', action, direction)}
                onTest={() => void runCustomAction(action)}
              />
            ))}
          </div>
        )}
        <div className="mt-3">
          <Button variant="ghost" size="sm" onClick={() => setEditing({ scope: 'global', action: blankAction() })}>
            <Plus className="size-3.5" /> Add global command
          </Button>
        </div>
      </SettingCard>

      <SettingCard
        title="This repository"
        description={
          mainPath
            ? overridden
              ? 'These replace the global actions of the same id for this repository.'
              : 'Using the global list. Override to add repository-specific actions.'
            : 'Open a repository to configure per-repository actions.'
        }
        action={
          mainPath && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                overridden ? setRepoCustomActions(mainPath, null) : setRepoCustomActions(mainPath, [...globalActions])
              }
            >
              {overridden ? 'Use global list' : 'Override for this repository'}
            </Button>
          )
        }
      >
        {!mainPath ? (
          <SettingEmpty
            icon={<Zap className="size-5" />}
            title="No repository open"
            description="Open a repository to configure per-repository actions."
          />
        ) : !overridden ? (
          <SettingEmpty
            icon={<Zap className="size-5" />}
            title="Using the global list"
            description={`${globalActions.length} global action${globalActions.length === 1 ? '' : 's'} apply here. Override to customise.`}
          />
        ) : repoActions.length === 0 ? (
          <SettingEmpty
            icon={<Zap className="size-5" />}
            title="No repository actions"
            description="Add an action specific to this repository."
          />
        ) : (
          <div className="flex flex-col divide-y divide-border-subtle">
            {repoActions.map((action) => (
              <ActionRow
                key={action.id}
                action={action}
                onEdit={() => setEditing({ scope: 'repo', action })}
                onDelete={() => remove('repo', action)}
                onMove={(direction) => move('repo', action, direction)}
                onTest={() => void runCustomAction(action)}
              />
            ))}
          </div>
        )}
        {mainPath && overridden && (
          <div className="mt-3">
            <Button variant="ghost" size="sm" onClick={() => setEditing({ scope: 'repo', action: blankAction() })}>
              <Plus className="size-3.5" /> Add repository action
            </Button>
          </div>
        )}
      </SettingCard>

      {editing && (
        <ActionEditor
          initial={editing.action}
          onSave={save}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  );
}
