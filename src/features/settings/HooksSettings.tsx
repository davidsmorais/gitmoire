import { useEffect, useState } from 'react';
import { Webhook } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, Switch } from '@darkmagicstudios/design-system';
import type { HookInfo } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { errorMessage } from '@/shared/copy';
import { highlightCode } from '@/shared/highlight';
import { useRepo } from '@/features/repository/store';
import { useSettings } from '@/features/settings/store';
import { openInEditor, preferredEditor, useEditors } from '@/features/settings/editors';
import { SettingCard, SettingEmpty, SettingRow } from './SettingCard';

export function HooksSettings({ repoPath: repoPathOverride }: { repoPath?: string | null }) {
  const openRepo = useRepo((s) => s.repo);
  const path = repoPathOverride ?? openRepo?.path ?? '';
  const runHooks = useSettings((s) => s.effectiveRunHooks(path || null));
  const setRepoRunHooks = useSettings((s) => s.setRepoRunHooks);
  const editorId = useSettings((s) => s.editorId);
  const { editors } = useEditors();
  const editor = preferredEditor(editors, editorId);
  const [hooks, setHooks] = useState<HookInfo[]>([]);
  const [viewing, setViewing] = useState<{ name: string; code: string } | null>(null);

  useEffect(() => {
    if (!path) {
      setHooks([]);
      return;
    }
    let cancelled = false;
    void ipc
      .hooksList(path)
      .then((list) => {
        if (!cancelled) setHooks(list);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [path]);

  const reload = async () => {
    if (!path) return;
    setHooks(await ipc.hooksList(path));
  };

  const toggle = async (hook: HookInfo, enabled: boolean) => {
    if (!path) return;
    try {
      await ipc.hookSetEnabled(path, hook.name, enabled);
      await reload();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const view = async (hook: HookInfo) => {
    if (!path) return;
    try {
      setViewing({ name: hook.name, code: await ipc.hookRead(path, hook.name) });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const present = hooks.filter((hook) => hook.exists);

  return (
    <div className="flex flex-col gap-4">
      <SettingCard
        settingId="hooks-run"
        title="Run hooks on commit"
        description="When off (default), gitmoire commits through libgit2 and no hooks run. Turn on to commit with the git CLI so pre-commit and commit-msg run — a failing hook stops the commit and shows its output."
      >
        <SettingRow
          title="Run hooks on commit"
          description="Per repository. Push/fetch hooks stay off because account auth is injected in-process."
          control={
            <Switch
              checked={runHooks}
              disabled={!path}
              onCheckedChange={(value) => path && setRepoRunHooks(path, value === true)}
            />
          }
        />
      </SettingCard>

      <SettingCard
        settingId="hooks-list"
        title="Hooks"
        description="Files in the hooks directory (core.hooksPath aware). Disabling renames the file to .disabled — nothing is deleted."
      >
        {present.length === 0 ? (
          <SettingEmpty
            icon={<Webhook className="size-5" />}
            title="No hooks installed"
            description="This repository has no hook files in its hooks directory."
          />
        ) : (
          <div className="flex flex-col divide-y divide-border-subtle">
            {present.map((hook) => (
              <div key={hook.name} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
                <span className="min-w-0 flex-1 truncate font-mono text-sm text-foreground" title={hook.path}>
                  {hook.name}
                </span>
                <Badge tone={hook.source === 'hooksPath' ? 'primary' : 'neutral'}>{hook.source}</Badge>
                <Button variant="ghost" size="sm" onClick={() => void view(hook)}>
                  View
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!editor}
                  onClick={() => editor && void openInEditor(editor.id, hook.path)}
                >
                  Open in editor
                </Button>
                <Switch
                  checked={hook.enabled}
                  onCheckedChange={(value) => void toggle(hook, value === true)}
                />
              </div>
            ))}
          </div>
        )}
      </SettingCard>

      <Dialog open={viewing !== null} onOpenChange={(open) => !open && setViewing(null)}>
        <DialogContent className="max-w-2xl" data-hook-view>
          <DialogHeader>
            <DialogTitle className="font-mono text-sm">{viewing?.name}</DialogTitle>
            <DialogDescription>Read-only. Edit the file with your editor to change it.</DialogDescription>
          </DialogHeader>
          <pre className="max-h-[60vh] overflow-auto rounded-md border border-border bg-surface-raised p-3 font-mono text-xs text-foreground">
            <code
              dangerouslySetInnerHTML={{
                __html: highlightCode(viewing?.code ?? '', 'bash'),
              }}
            />
          </pre>
        </DialogContent>
      </Dialog>
    </div>
  );
}
