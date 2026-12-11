import { useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { ArrowRightLeft, Download, Eye, LayoutTemplate, RefreshCw, Trash2 } from 'lucide-react';
import {
  Badge,
  Button,
  Hint,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Switch,
} from '@darkmagicstudios/design-system';
import type {
  HerdrLayoutPreview,
  HerdrLayoutRemovePlan,
  HerdrLayoutRun,
  InstalledHerdrLayout,
} from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';
import { confirmDialog } from '@/components/confirm';
import { failToast } from '@/shared/copy';
import { Field, SettingCard, SettingEmpty, SettingRow } from './SettingCard';

function shortCommit(commit: string): string {
  return commit.slice(0, 8);
}

export function HerdrLayoutsCard() {
  const [layouts, setLayouts] = useState<InstalledHerdrLayout[]>([]);
  const [loading, setLoading] = useState(true);
  const [source, setSource] = useState('');
  const [layoutName, setLayoutName] = useState('');
  const [branch, setBranch] = useState('');
  const [preview, setPreview] = useState<HerdrLayoutPreview | null>(null);
  const [switchAfter, setSwitchAfter] = useState(true);
  const [replaceKeys, setReplaceKeys] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState('');

  const reload = useCallback(async () => {
    try {
      const state = await ipc.projectsList();
      setLayouts(state.herdrLayouts ?? []);
    } catch (error) {
      failToast('Load Herdr layouts', error);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const showRun = (result: HerdrLayoutRun, success: string) => {
    setLog(result.output);
    if (result.code === 0) {
      toast.success(success);
      return true;
    }
    toast.error(success.replace(/^Installed|Switched|Updated|Removed/, 'Failed'), {
      description: result.output.trim().split('\n').slice(-3).join('\n'),
    });
    return false;
  };

  const runPreview = async () => {
    const trimmed = source.trim();
    if (!trimmed) return;
    setBusy('preview');
    try {
      const result = await ipc.herdrLayoutPreview({
        source: trimmed,
        layout: layoutName.trim() || null,
        branch: branch.trim() || null,
      });
      setPreview(result);
      setLog(result.output);
      if (!result.ok) toast.error('Preview failed — see the output below');
    } catch (error) {
      failToast('Preview layout', error);
    } finally {
      setBusy(null);
    }
  };

  const runAdd = async () => {
    const trimmed = source.trim();
    if (!trimmed) return;
    setBusy('add');
    try {
      const result = await ipc.herdrLayoutAdd({
        source: trimmed,
        layout: layoutName.trim() || null,
        branch: branch.trim() || null,
        noSwitch: !switchAfter,
        force: replaceKeys,
      });
      if (showRun(result, `Installed ${layoutName.trim() || 'layout'}`)) {
        setPreview(null);
        await reload();
      }
    } catch (error) {
      failToast('Install layout', error);
    } finally {
      setBusy(null);
    }
  };

  const runSwitch = async (entry: InstalledHerdrLayout) => {
    setBusy(`switch:${entry.layoutName}`);
    try {
      const result = await ipc.herdrLayoutSwitch(entry.layoutName);
      showRun(result, `Switched to ${entry.layoutName}`);
    } catch (error) {
      failToast('Switch layout', error);
    } finally {
      setBusy(null);
    }
  };

  const runUpdate = async (entry: InstalledHerdrLayout) => {
    setBusy(`update:${entry.layoutName}`);
    try {
      const result = await ipc.herdrLayoutUpdate(entry.layoutName);
      if (showRun(result, `Updated ${entry.layoutName}`)) await reload();
    } catch (error) {
      failToast('Update layout', error);
    } finally {
      setBusy(null);
    }
  };

  const runRemove = async (entry: InstalledHerdrLayout) => {
    let plan: HerdrLayoutRemovePlan;
    try {
      plan = await ipc.herdrLayoutRemovePlan(entry.layoutName, false);
    } catch (error) {
      failToast('Remove layout', error);
      return;
    }
    const keptText =
      plan.kept.length > 0
        ? plan.kept.map((kept) => `Kept: ${kept}`).join('\n')
        : 'Your keys.json bindings, statusline wrapper and clone are kept.';
    const ok = await confirmDialog({
      title: `Remove "${entry.layoutName}"?`,
      description: `This removes the layout and its mods from the Herdr app home:\n\n${plan.files.join('\n')}\n\n${keptText}`,
      confirmLabel: 'Remove layout',
      destructive: true,
    });
    if (!ok) return;
    setBusy(`remove:${entry.layoutName}`);
    try {
      const result = await ipc.herdrLayoutRemove(entry.layoutName, false);
      if (showRun(result, `Removed ${entry.layoutName}`)) await reload();
    } catch (error) {
      failToast('Remove layout', error);
    } finally {
      setBusy(null);
    }
  };

  const multiLayout = preview !== null && preview.layouts.length > 1;

  return (
    <SettingCard
      title="Herdr layouts"
      description="Install Herdr gallery layouts from a GitHub repo, gallery page or local folder into the Herdr app home. Installing merges the layout's keys.json, wraps your Claude Code statusline when one ships (backed up first), then checks every mod with herdr-app."
      settingId="herdr-layouts"
    >
      <div className="flex flex-col gap-4">
        {loading ? (
          <div className="flex items-center gap-2 text-xs text-muted">
            <Spinner /> Loading installed layouts…
          </div>
        ) : layouts.length === 0 ? (
          <SettingEmpty
            icon={<LayoutTemplate className="size-4" />}
            title="No Herdr layouts installed via gitmoire"
            description="Add one below, or from a terminal: gitmoire add layout <owner/repo>."
          />
        ) : (
          <div className="flex flex-col divide-y divide-border-subtle">
            {layouts.map((entry) => (
              <div key={entry.clonePath} className="flex items-center gap-3 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-foreground">{entry.layoutName}</span>
                    {entry.checkFailed && <Badge tone="danger">check failed</Badge>}
                    <span className="font-mono text-[11px] text-faint">{shortCommit(entry.commit)}</span>
                  </div>
                  <p className="truncate text-xs text-muted" title={entry.source}>
                    {entry.source} · {entry.mods.length} mod{entry.mods.length === 1 ? '' : 's'}
                  </p>
                </div>
                <Hint label="Switch Herdr to this layout">
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={busy !== null}
                    onClick={() => void runSwitch(entry)}
                    aria-label={`Switch to ${entry.layoutName}`}
                  >
                    {busy === `switch:${entry.layoutName}` ? <Spinner /> : <ArrowRightLeft className="size-4" />}
                  </Button>
                </Hint>
                <Hint label="Fetch the latest commit and reinstall">
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={busy !== null}
                    onClick={() => void runUpdate(entry)}
                    aria-label={`Update ${entry.layoutName}`}
                  >
                    {busy === `update:${entry.layoutName}` ? <Spinner /> : <RefreshCw className="size-4" />}
                  </Button>
                </Hint>
                <Hint label="Remove this layout">
                  <Button
                    variant="ghost"
                    size="icon"
                    disabled={busy !== null}
                    onClick={() => void runRemove(entry)}
                    aria-label={`Remove ${entry.layoutName}`}
                  >
                    {busy === `remove:${entry.layoutName}` ? <Spinner /> : <Trash2 className="size-4 text-danger" />}
                  </Button>
                </Hint>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-col gap-3 border-t border-border-subtle pt-4">
          <Field
            label="Repository"
            hint="owner/repo, git URL, herdr.dev/layouts/… or a local path"
          >
            <Input
              value={source}
              onChange={(e) => {
                setSource(e.target.value);
                setPreview(null);
              }}
              placeholder="mortalius/herdr-of-the-storm"
              disabled={busy !== null}
            />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            {multiLayout ? (
              <Field label="Layout" hint="this repo ships several — pick one, then review again">
                <Select
                  value={layoutName || preview.layouts[0]}
                  onValueChange={(value) => {
                    setLayoutName(value);
                    setPreview(null);
                  }}
                >
                  <SelectTrigger className="h-8 w-full text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {preview.layouts.map((name) => (
                      <SelectItem key={name} value={name} className="text-xs">
                        {name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : (
              <Field label="Layout" hint="optional, when the repo ships several">
                <Input
                  value={layoutName}
                  onChange={(e) => {
                    setLayoutName(e.target.value);
                    setPreview(null);
                  }}
                  placeholder="Auto"
                  disabled={busy !== null}
                />
              </Field>
            )}
            <Field label="Branch" hint="optional">
              <Input
                value={branch}
                onChange={(e) => {
                  setBranch(e.target.value);
                  setPreview(null);
                }}
                placeholder="Default"
                disabled={busy !== null}
              />
            </Field>
          </div>
          <SettingRow
            title="Switch to the layout after installing"
            description="Runs herdr-app layout.switch when Herdr is running."
            control={<Switch checked={switchAfter} onCheckedChange={setSwitchAfter} disabled={busy !== null} />}
          />
          <SettingRow
            title="Replace colliding keys.json bindings"
            description="By default your existing bindings win and collisions are reported."
            control={<Switch checked={replaceKeys} onCheckedChange={setReplaceKeys} disabled={busy !== null} />}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void runPreview()}
              disabled={busy !== null || !source.trim()}
            >
              {busy === 'preview' ? <Spinner /> : <Eye className="size-3.5" />}
              Review audit &amp; plan
            </Button>
            <Button
              size="sm"
              onClick={() => void runAdd()}
              disabled={busy !== null || !source.trim() || preview === null || !preview.ok}
            >
              {busy === 'add' ? <Spinner /> : <Download className="size-3.5" />}
              Install layout
            </Button>
            {preview !== null && !preview.ok && (
              <span className="text-xs text-danger">Preview failed — fix the input and review again.</span>
            )}
            {preview === null && (
              <span className="text-xs text-faint">Review first: it clones the repo and shows the audit and install plan. Nothing is installed yet.</span>
            )}
          </div>
        </div>

        {log && (
          <pre className="max-h-64 overflow-auto whitespace-pre-wrap rounded-md border border-border-subtle bg-surface-raised px-3 py-2 font-mono text-[11px] leading-relaxed text-muted [overflow-wrap:anywhere]">
            {log}
          </pre>
        )}
      </div>
    </SettingCard>
  );
}
