import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { Toaster, toast } from 'sonner';
import { Spinner, TooltipProvider } from '@darkmagicstudios/design-system';
import { SplashScreen } from './SplashScreen';
import { ConfirmHost } from '@/components/confirm';
import { ProfilePromptHost } from '@/components/profilePrompt';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { HookFailureHost } from '@/components/HookFailureHost';
import { WelcomePage } from '@/features/repository/WelcomePage';
import { AddAgentDialog } from '@/features/agents/AddAgentDialog';
import { OrchestratorDialog } from '@/features/orchestra/OrchestratorDialog';
import { BattleplanDialog } from '@/features/orchestra/BattleplanDialog';
import { useOrchestraBus } from '@/features/orchestra/useOrchestraBus';
import { agentTabAction, useAgents } from '@/features/agents/store';
import { cycleAgentRepo, focusAgentRepoSlot } from '@/features/agents/agentRepoNav';

const RepositoryPage = lazy(() =>
  import('@/features/repository/RepositoryPage').then((m) => ({ default: m.RepositoryPage })),
);
const StatsPage = lazy(() =>
  import('@/features/stats/StatsPage').then((m) => ({ default: m.StatsPage })),
);
const AgentsPage = lazy(() =>
  import('@/features/agents/AgentsPage').then((m) => ({ default: m.AgentsPage })),
);
import { useRepo } from '@/features/repository/store';
import { logoFromMap, useProjects } from '@/features/home/projectsStore';
import {
  applyInterfaceFont,
  applyInterfaceFontSize,
  applyTerminalFont,
  applyTheme,
  effectiveLogoAccentLockFor,
  setAccentContext,
  themeBase,
  useSettings,
} from '@/features/settings/store';
import { extractAccentFromImage, extractPaletteFromImage, type AccentBase } from '@/features/settings/logoAccent';
import { shiftHexHue, worktreeGroupHueFor } from '@darkmagicstudios/core';
import { GRAPH_COLOR_COUNT } from '@/features/settings/graphColors';
import { useUi, type ClonePreset } from '@/features/ui/store';
import { useShortcuts, type Shortcut } from '@/shared/useShortcuts';
import { setLiveScopesForPath } from '@/shared/liveScopes';
import { KeymapOverlay } from '@/components/KeymapOverlay';
import { ipc, isTauri, listen, quitApp, type CliRequest } from '@/core/ipc';
import { useOmarchySync } from '@/features/settings/useOmarchySync';
import { UpdateDialog } from '@/features/updater/UpdateDialog';
import { WhatsNewDialog } from '@/features/updater/WhatsNewDialog';
import { useAgentSummonShortcuts } from '@/features/agents/useAgentSummon';
import { setAgentsNavigate } from '@/features/agents/agentsNavigate';
import { setRepoNavigate } from '@/features/repository/repoNavigate';
import { activateRepoJumpSlot, cycleRepoTab } from '@/features/repository/repoActions';
import { reopenLastClosedTab } from '@/features/ui/reopenClosedTab';

function focusAgentsTerminal(): void {
  const ta = document.querySelector(
    '[data-agents-terminal-host] .xterm-helper-textarea',
  ) as HTMLElement | null;
  if (ta) {
    ta.focus();
    return;
  }
  const host = document.querySelector('[data-agents-terminal-host]') as HTMLElement | null;
  host?.focus();
}

function Shell() {
  const [splash, setSplash] = useState(true);
  const loadRecents = useRepo((s) => s.loadRecents);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    setLiveScopesForPath(location.pathname);
  }, [location.pathname]);

  useEffect(() => {
    setAgentsNavigate(() => navigate('/agents'));
    setRepoNavigate(() => navigate('/repo'));
    return () => {
      setAgentsNavigate(null);
      setRepoNavigate(null);
    };
  }, [navigate]);

  const appShortcuts = useMemo<Shortcut[]>(
    () => [
      { id: 'app.zoomIn', handler: () => useSettings.getState().zoomIn(), allowInInput: true, allowInDialog: true },
      { id: 'app.zoomOut', handler: () => useSettings.getState().zoomOut(), allowInInput: true, allowInDialog: true },
      { id: 'app.zoomReset', handler: () => useSettings.getState().zoomReset(), allowInInput: true, allowInDialog: true },
      { id: 'app.quit', handler: () => void quitApp() },
      {
        id: 'app.reopenClosedTab',
        allowInInput: true,
        handler: () => {
          void reopenLastClosedTab(location.pathname);
        },
      },
      {
        id: 'agent.togglePane',
        allowInInput: true,
        handler: () => {
          if (location.pathname === '/agents') {
            if (useRepo.getState().repo) navigate('/repo');
            return;
          }
          navigate('/agents');
          requestAnimationFrame(() => focusAgentsTerminal());
        },
      },
    ],
    [location.pathname, navigate],
  );

  const agentGlobalShortcuts = useMemo<Shortcut[]>(() => {
    if (location.pathname === '/welcome') return [];
    const ensureAgentsRoute = () => {
      if (location.pathname !== '/agents') navigate('/agents');
    };
    return [
      {
        id: 'agents.newAgent',
        allowInInput: true,
        handler: () => {
          ensureAgentsRoute();
          useUi.getState().openDialog('addAgent');
        },
      },
      {
        id: 'agents.orchestrator',
        allowInInput: true,
        handler: () => {
          ensureAgentsRoute();
          useUi.getState().openDialog('orchestrator');
        },
      },
    ];
  }, [location.pathname, navigate]);

  const agentRouteShortcuts = useMemo<Shortcut[]>(() => {
    if (location.pathname !== '/agents') return [];
    return [
      { id: 'agent.nextTab', allowInInput: true, handler: () => agentTabAction.next() },
      { id: 'agent.prevTab', allowInInput: true, handler: () => agentTabAction.prev() },
      {
        id: 'agents.jumpRepo',
        allowInInput: true,
        handler: (event: KeyboardEvent) => {
          const codeDigit = /^Digit([1-9])$/.exec(event.code ?? '');
          const numpadDigit = /^Numpad([1-9])$/.exec(event.code ?? '');
          const keyDigit = /^[1-9]$/.test(event.key) ? event.key : null;
          const digit = codeDigit?.[1] ?? numpadDigit?.[1] ?? keyDigit;
          if (digit) focusAgentRepoSlot(Number(digit));
        },
      },
      { id: 'agents.prevRepo', allowInInput: true, handler: () => cycleAgentRepo(-1) },
      { id: 'agents.nextRepo', allowInInput: true, handler: () => cycleAgentRepo(1) },
      {
        id: 'agent.tabNumber',
        allowInInput: true,
        handler: (event: KeyboardEvent) => {
          const codeDigit = /^Digit([1-9])$/.exec(event.code ?? '');
          const keyDigit = /^[1-9]$/.test(event.key) ? event.key : null;
          const digit = codeDigit ? codeDigit[1] : keyDigit;
          if (digit) agentTabAction.jump(Number(digit) - 1);
        },
      },
      { id: 'agent.closeTab', allowInInput: true, handler: () => useAgents.getState().closeActiveAgent() },
    ];
  }, [location.pathname]);

  const chromeRepoTabShortcuts = useMemo<Shortcut[]>(() => {
    const path = location.pathname;
    if (path !== '/welcome' && path !== '/agents') return [];
    return [
      {
        id: 'repo.switchRepo',
        allowInInput: true,
        handler: (event: KeyboardEvent) => {
          const codeDigit = /^Digit([1-9])$/.exec(event.code ?? '');
          const numpadDigit = /^Numpad([1-9])$/.exec(event.code ?? '');
          const keyDigit = /^[1-9]$/.test(event.key) ? event.key : null;
          const digit = codeDigit?.[1] ?? numpadDigit?.[1] ?? keyDigit;
          if (digit) activateRepoJumpSlot(Number(digit));
        },
      },
      { id: 'repo.prevRepo', allowInInput: true, handler: () => cycleRepoTab(-1) },
      { id: 'repo.nextRepo', allowInInput: true, handler: () => cycleRepoTab(1) },
    ];
  }, [location.pathname]);

  useShortcuts([...appShortcuts, ...agentGlobalShortcuts, ...agentRouteShortcuts, ...chromeRepoTabShortcuts]);
  useAgentSummonShortcuts();
  useOrchestraBus();

  useEffect(() => {
    agentTabAction.next = () => useAgents.getState().cycleAgent(1);
    agentTabAction.prev = () => useAgents.getState().cycleAgent(-1);
    agentTabAction.jump = (index: number) => useAgents.getState().jumpToAgent(index);
  }, []);

  useEffect(() => {
    void useProjects.getState().load();
    const splashStart = Date.now();
    const splashFloor = useSettings.getState().reduceMotion ? 0 : 600;
    let finished = false;
    let readyTimer: number | undefined;
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    let pendingClone: ClonePreset | null = null;
    const openClone = (preset: ClonePreset) => {
      useUi.getState().openDialog('clone', preset);
      if (!useRepo.getState().repo) navigate('/welcome', { replace: true });
    };
    const finishSplash = () => {
      if (finished) return;
      finished = true;
      setSplash(false);
      if (pendingClone) openClone(pendingClone);
      else navigate(useRepo.getState().repo ? '/repo' : '/welcome', { replace: true });
    };
    const openFromCli = (path: string) => {
      const { repo, opening } = useRepo.getState();
      if (opening === path || repo?.path === path) {
        if (finished) navigate('/repo');
        return Promise.resolve();
      }
      return useRepo
        .getState()
        .open(path)
        .then(() => {
          if (finished) navigate('/repo');
          else finishSplash();
        })
        .catch((error) => {
          toast.error(
            `Could not open repository: ${(error as { message?: string }).message ?? error}`,
          );
          if (!finished) finishSplash();
        });
    };
    const restoreLastRepo = () => {
      if (!isTauri()) return Promise.resolve();
      if (useSettings.getState().startupTarget !== 'last') return Promise.resolve();
      if (useRepo.getState().repo) return Promise.resolve();
      const last = useRepo.getState().recents[0];
      if (!last) return Promise.resolve();
      return ipc
        .pathsExist([last.path])
        .then((flags) => (flags[0] ? openFromCli(last.path) : undefined))
        .catch(() => undefined);
    };
    const runCli = (request: CliRequest) => {
      if (request.kind === 'open') return openFromCli(request.path);
      const preset: ClonePreset = {
        url: request.url,
        into: request.into,
        branch: request.branch,
      };
      if (finished) openClone(preset);
      else pendingClone = preset;
      return Promise.resolve();
    };
    const splashFallback = window.setTimeout(() => {
      if (!useRepo.getState().opening) finishSplash();
    }, 1600);
    void loadRecents()
      .catch(() => undefined)
      .then(() => ipc.cliPendingOpen())
      .then((request) => (request ? runCli(request) : restoreLastRepo()))
      .catch(() => undefined)
      .finally(() => {
        if (useRepo.getState().opening) return;
        readyTimer = window.setTimeout(
          finishSplash,
          Math.max(0, splashFloor - (Date.now() - splashStart)),
        );
      });
    void listen('cli-request', (payload) => {
      const request = payload as CliRequest | null;
      if (request?.kind === 'open' || request?.kind === 'clone') void runCli(request);
    }).then((fn) => {
      if (cancelled) fn();
      else unlisten = fn;
    });
    let stopUpdates: (() => void) | undefined;
    void import('@/features/updater/check').then(({ startAutoUpdater }) => {
      if (cancelled) return;
      stopUpdates = startAutoUpdater();
    });
    return () => {
      cancelled = true;
      unlisten?.();
      clearTimeout(splashFallback);
      if (readyTimer !== undefined) clearTimeout(readyTimer);
      stopUpdates?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      {!splash && (
        <Suspense
          fallback={
            <div className="flex h-full items-center justify-center bg-background">
              <Spinner className="size-5" />
            </div>
          }
        >
          <Routes>
            <Route path="/welcome" element={<WelcomePage />} />
            <Route path="/repo" element={<RepositoryPage />} />
            <Route path="/agents" element={<AgentsPage />} />
            <Route path="/stats" element={<StatsPage />} />
            <Route path="*" element={<WelcomePage />} />
          </Routes>
          <AddAgentDialog />
          <OrchestratorDialog />
          <BattleplanDialog />
          <KeymapOverlay />
        </Suspense>
      )}
      <AnimatePresence>{splash && <SplashScreen key="splash" />}</AnimatePresence>
    </>
  );
}

export type LogoAccentExtractor = (
  dataUrl: string,
  base: AccentBase,
  signal?: AbortSignal,
) => Promise<string | null>;

export function syncRepoLogoAccent(
  repoPath: string | null,
  logo: string | undefined,
  lockEnabled: boolean,
  base: AccentBase,
  extract: LogoAccentExtractor,
  hueShift = 0,
  shiftHex?: (hex: string, degrees: number) => string | null,
): () => void {
  const { applyEffectiveAccent, setRepoLogoAccent } = useSettings.getState();
  setAccentContext({ repoPath, hasLogo: Boolean(logo), worktreeHue: hueShift });
  applyEffectiveAccent();
  if (!logo || !lockEnabled) {
    setRepoLogoAccent(null, null);
    applyEffectiveAccent();
    return () => undefined;
  }
  const controller = new AbortController();
  let active = true;
  void extract(logo, base, controller.signal)
    .then((hex) => {
      if (!active) return;
      const shifted = hueShift && shiftHex && hex ? (shiftHex(hex, hueShift) ?? hex) : hex;
      setRepoLogoAccent(shifted, repoPath);
      applyEffectiveAccent();
    })
    .catch(() => {
      if (!active) return;
      setRepoLogoAccent(null, null);
      applyEffectiveAccent();
    });
  return () => {
    active = false;
    controller.abort();
  };
}

export type LogoPaletteExtractor = (
  dataUrl: string,
  base: AccentBase,
  count: number,
  signal?: AbortSignal,
) => Promise<string[] | null>;

export function syncRepoGraphPalette(
  repoPath: string | null,
  logo: string | undefined,
  graphPreset: string,
  base: AccentBase,
  extract: LogoPaletteExtractor,
  hueShift = 0,
  shiftHex?: (hex: string, degrees: number) => string | null,
): () => void {
  const { applyEffectiveGraphColors, setProjectGraphPalette } = useSettings.getState();
  if (graphPreset !== 'project' || !logo) {
    setProjectGraphPalette(null, null);
    applyEffectiveGraphColors();
    return () => undefined;
  }
  const controller = new AbortController();
  let active = true;
  void extract(logo, base, GRAPH_COLOR_COUNT, controller.signal)
    .then((palette) => {
      if (!active) return;
      const shifted =
        palette && hueShift && shiftHex
          ? palette.map((hex) => shiftHex(hex, hueShift) ?? hex)
          : palette;
      setProjectGraphPalette(shifted, repoPath);
      applyEffectiveGraphColors();
    })
    .catch(() => {
      if (!active) return;
      setProjectGraphPalette(null, null);
      applyEffectiveGraphColors();
    });
  return () => {
    active = false;
    controller.abort();
  };
}

export function App() {
  const theme = useSettings((s) => s.theme);
  const reduceMotion = useSettings((s) => s.reduceMotion);
  const sshKeyPath = useSettings((s) => s.sshKeyPath);
  const sshUseAgent = useSettings((s) => s.sshUseAgent);
  const useCredentialHelper = useSettings((s) => s.useCredentialHelper);
  const logoAccentLock = useSettings((s) => s.logoAccentLock);
  const logoAccentLockOverrides = useSettings((s) => s.logoAccentLockOverrides);
  const repoPath = useRepo((s) => s.repo?.path ?? null);
  const mainPath = useRepo((s) => s.repo?.mainPath ?? null);
  const isWorktree = useRepo((s) => s.repo?.isWorktree ?? false);
  const logos = useProjects((s) => s.logos);
  const logo = repoPath
    ? (logoFromMap(logos, repoPath) ?? (isWorktree && mainPath ? logoFromMap(logos, mainPath) : undefined))
    : undefined;
  const worktreeHue = isWorktree && repoPath ? worktreeGroupHueFor(repoPath, mainPath) : 0;
  const graphPreset = useSettings((s) => s.graphPreset);
  const interfaceFont = useSettings((s) => s.interfaceFont);
  const terminalFont = useSettings((s) => s.terminalFont);
  const interfaceFontSize = useSettings((s) => s.interfaceFontSize);
  const omarchyAccent = useSettings((s) => s.accent === 'omarchy');
  const base = themeBase(theme);
  useOmarchySync(theme === 'omarchy' || omarchyAccent);

  useEffect(() => {
    applyTheme(theme);
    useSettings.getState().applyEffectiveGraphColors();
  }, [theme]);

  useEffect(() => {
    applyInterfaceFont(interfaceFont);
    applyTerminalFont(terminalFont);
    applyInterfaceFontSize(interfaceFontSize);
  }, [interfaceFont, terminalFont, interfaceFontSize]);

  useEffect(() => {
    const lockEnabled = effectiveLogoAccentLockFor(
      logoAccentLockOverrides,
      logoAccentLock,
      repoPath,
    );
    return syncRepoLogoAccent(repoPath, logo, lockEnabled, base, extractAccentFromImage, worktreeHue, shiftHexHue);
  }, [repoPath, logo, logoAccentLock, logoAccentLockOverrides, base, worktreeHue]);

  useEffect(() => {
    return syncRepoGraphPalette(
      repoPath,
      logo,
      graphPreset,
      base,
      extractPaletteFromImage,
      worktreeHue,
      shiftHexHue,
    );
  }, [repoPath, logo, graphPreset, base, worktreeHue]);

  useEffect(() => {
    void ipc.setCredentialPrefs(sshKeyPath.trim() || null, sshUseAgent, useCredentialHelper);
  }, [sshKeyPath, sshUseAgent, useCredentialHelper]);

  useEffect(() => {
    const onContextMenu = (e: MouseEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return;
      e.preventDefault();
    };
    document.addEventListener('contextmenu', onContextMenu);
    return () => document.removeEventListener('contextmenu', onContextMenu);
  }, []);

  return (
    <ErrorBoundary>
    <MotionConfig reducedMotion={reduceMotion ? 'always' : 'never'}>
      <TooltipProvider>
      <MemoryRouter initialEntries={['/']}>
        <div className="h-full">
          <ErrorBoundary>
            <Shell />
          </ErrorBoundary>
        </div>
      </MemoryRouter>
      <ConfirmHost />
      <ProfilePromptHost />
      <HookFailureHost />
      <UpdateDialog />
      <WhatsNewDialog />
      <Toaster
        position="bottom-left"
        theme={themeBase(theme)}
        closeButton
        gap={8}
        toastOptions={{
          style: {
            background: 'hsl(var(--surface-overlay))',
            border: '1px solid hsl(var(--border))',
            color: 'hsl(var(--foreground))',
            boxShadow: 'var(--shadow-soft)',
            borderRadius: 'var(--radius)',
          },
          classNames: {
            success: '!border-l-[3px] !border-l-success',
            error: '!border-l-[3px] !border-l-danger',
            warning: '!border-l-[3px] !border-l-primary',
            info: '!border-l-[3px] !border-l-info',
          },
        }}
      />
      </TooltipProvider>
    </MotionConfig>
    </ErrorBoundary>
  );
}
