import { useEffect, useState } from 'react';
import { KeyRound, RefreshCw, Trash2, Wifi } from 'lucide-react';
import {
  Button,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Spinner,
  Switch,
} from '@darkmagicstudios/design-system';
import { LINEAR_KEY_PROVIDER, fetchLinearViewerId } from '@darkmagicstudios/core';
import { ipc, isTauri } from '@/core/ipc';
import { useRepo } from '@/features/repository/store';
import { useSettings } from '@/features/settings/store';
import { Field, SettingCard } from '@/features/settings/SettingCard';
import { useLinear } from './store';

export function LinearSettings({ mainPath: mainPathOverride }: { mainPath?: string | null }) {
  const repo = useRepo((s) => s.repo);
  const mainPath = mainPathOverride ?? repo?.mainPath ?? repo?.path ?? null;
  const linearProjectFor = useSettings((s) => s.linearProjectFor);
  const setLinearProject = useSettings((s) => s.setLinearProject);
  const linearWritebackEnabled = useSettings((s) => s.linearWritebackEnabled);
  const setLinearWritebackEnabled = useSettings((s) => s.setLinearWritebackEnabled);
  const projects = useLinear((s) => s.projects);
  const projectsLoading = useLinear((s) => s.projectsLoading);
  const projectsError = useLinear((s) => s.projectsError);
  const hasKey = useLinear((s) => s.hasKey);
  const loadProjects = useLinear((s) => s.loadProjects);

  const [keyInput, setKeyInput] = useState('');
  const [keySaved, setKeySaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  useEffect(() => {
    void useLinear.getState().checkKey().then((ok) => setKeySaved(ok));
  }, []);

  const mapped = linearProjectFor(mainPath);

  const saveKey = async () => {
    const value = keyInput.trim();
    if (!value || saving) return;
    setSaving(true);
    try {
      await ipc.aiKeySet(LINEAR_KEY_PROVIDER, value);
      setKeyInput('');
      setKeySaved(true);
      setTestResult(null);
      useLinear.getState().setHasKey(true);
      await useLinear.getState().loadProjects();
    } catch (error) {
      setTestResult((error as { message?: string }).message ?? String(error));
    } finally {
      setSaving(false);
    }
  };

  const clearKey = async () => {
    try {
      await ipc.aiKeySet(LINEAR_KEY_PROVIDER, '');
    } catch {
      return;
    }
    setKeySaved(false);
    setTestResult(null);
    useLinear.getState().setHasKey(false);
  };

  const testConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      if (!isTauri()) {
        setTestResult('Demo mode — connect a real key in the desktop app.');
        return;
      }
      const key = await ipc.aiKeyGet(LINEAR_KEY_PROVIDER);
      if (!key?.trim()) {
        setTestResult('No API key saved yet.');
        return;
      }
      await fetchLinearViewerId((request) => ipc.httpRequest(request), key);
      setTestResult('Reachable');
      useLinear.getState().setHasKey(true);
    } catch (error) {
      setTestResult((error as { message?: string }).message ?? String(error));
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <SettingCard
        title="API key"
        description="A Linear personal API key. Stored in the OS keychain like other secrets — never written to disk. Create one in Linear → Settings → Security → Personal API keys."
      >
        <div className="flex flex-col gap-3">
          {keySaved ? (
            <div className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-1.5 text-xs text-muted">
                <span className="size-1.5 rounded-full bg-success" />
                Key saved in keychain
              </span>
              <Button variant="secondary" size="sm" onClick={() => void clearKey()}>
                <Trash2 className="size-3.5" />
                Remove key
              </Button>
            </div>
          ) : (
            <Field label="Personal API key">
              <div className="flex gap-2">
                <Input
                  type="password"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void saveKey();
                  }}
                  placeholder="lin_api_…"
                  className="font-mono"
                />
                <Button variant="secondary" size="sm" disabled={!keyInput.trim() || saving} onClick={() => void saveKey()}>
                  {saving ? <Spinner /> : <KeyRound className="size-3.5" />}
                  Save
                </Button>
              </div>
            </Field>
          )}
          <div className="flex items-center justify-between gap-3 border-t border-border-subtle pt-3">
            <span className="text-xs text-muted [overflow-wrap:anywhere]">
              {testResult ?? (hasKey ? 'Key on file.' : 'No key saved yet.')}
            </span>
            <Button variant="secondary" size="sm" onClick={() => void testConnection()} disabled={testing}>
              {testing ? <Spinner /> : <Wifi className="size-3.5" />}
              Test connection
            </Button>
          </div>
        </div>
      </SettingCard>

      <SettingCard
        title="Update Linear when you start work"
        description="When enabled, gitmoire moves the issue to your team's in-progress state when you create a worktree or deploy the orchestrator from that issue, and links the pull request when you create one on the matching branch. Failures show a toast and never block the work itself."
      >
        <div className="flex items-center justify-between gap-3">
          <span className="text-xs text-muted">Move issues in progress and link pull requests</span>
          <Switch checked={linearWritebackEnabled} onCheckedChange={setLinearWritebackEnabled} />
        </div>
      </SettingCard>

      <SettingCard
        title="Project for this repository"
        description={
          repo
            ? `Issues from this Linear project appear under Issues for ${repo.name}, ordered by priority and assigned to you.`
            : 'Open a repository to map it to a Linear project.'
        }
      >
        {!repo || !mainPath ? (
          <p className="text-xs text-faint">No repository open.</p>
        ) : !hasKey && !projectsLoading ? (
          <p className="text-xs text-faint">Save an API key first, then pick a project.</p>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
              <Select
                value={mapped?.id ?? ''}
                onValueChange={(value) => {
                  if (!value) {
                    setLinearProject(mainPath, null);
                    return;
                  }
                  const project = projects.find((entry) => entry.id === value);
                  if (project) setLinearProject(mainPath, { id: project.id, name: project.name });
                }}
              >
                <SelectTrigger className="h-9 flex-1">
                  <SelectValue placeholder="Choose a Linear project" />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((project) => (
                    <SelectItem key={project.id} value={project.id}>
                      {project.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="ghost" size="icon-sm" aria-label="Reload Linear projects" onClick={() => void loadProjects()} disabled={projectsLoading}>
                <RefreshCw className={projectsLoading ? 'size-3.5 animate-spin' : 'size-3.5'} />
              </Button>
              {mapped && (
                <Button variant="ghost" size="sm" onClick={() => setLinearProject(mainPath, null)}>
                  Clear
                </Button>
              )}
            </div>
            {projectsError && <p className="text-xs text-danger [overflow-wrap:anywhere]">{projectsError}</p>}
            {!projectsError && projects.length === 0 && !projectsLoading && (
              <p className="text-xs text-faint">No projects found for this key.</p>
            )}
          </div>
        )}
      </SettingCard>
    </div>
  );
}
