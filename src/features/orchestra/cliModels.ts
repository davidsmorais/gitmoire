import { create } from 'zustand';
import { ipc } from '@/core/ipc';
import { useAgents } from '@/features/agents/store';
import { modelSuggestions } from './roles';

export interface CliModel {
  id: string;
  label: string;
}

export interface ModelEntry {
  status: 'idle' | 'loading' | 'ready' | 'error';
  models: CliModel[];
  error?: string;
}

interface CliModelsState {
  byAgent: Record<string, ModelEntry>;
  load: (agentId: string, force?: boolean) => Promise<void>;
}

const EMPTY: ModelEntry = { status: 'idle', models: [] };

function staticModels(agentId: string): CliModel[] {
  return modelSuggestions(agentId).map((id) => ({ id, label: id }));
}

export function mergeModels(primary: CliModel[], extra: CliModel[]): CliModel[] {
  const seen = new Set(primary.map((m) => m.id));
  return [...primary, ...extra.filter((m) => !seen.has(m.id))];
}

export function filterModels(models: CliModel[], query: string, limit: number): { shown: CliModel[]; hidden: number } {
  const q = query.trim().toLowerCase();
  const exact = q !== '' && models.some((m) => m.id.toLowerCase() === q);
  const matches =
    !q || exact
      ? models
      : models.filter((m) => m.id.toLowerCase().includes(q) || m.label.toLowerCase().includes(q));
  return { shown: matches.slice(0, limit), hidden: Math.max(0, matches.length - limit) };
}

export const useCliModels = create<CliModelsState>()((set, get) => ({
  byAgent: {},
  load: async (agentId, force = false) => {
    const current = get().byAgent[agentId];
    if (!force && current && current.status !== 'idle' && current.status !== 'error') return;
    const agent = useAgents.getState().detected.find((a) => a.id === agentId);
    if (!agent) return;
    set((s) => ({
      byAgent: { ...s.byAgent, [agentId]: { status: 'loading', models: current?.models ?? [] } },
    }));
    try {
      const found = await ipc.aiCliModels(agentId, agent.path);
      set((s) => ({
        byAgent: {
          ...s.byAgent,
          [agentId]: { status: 'ready', models: mergeModels(found, staticModels(agentId)) },
        },
      }));
    } catch (error) {
      set((s) => ({
        byAgent: {
          ...s.byAgent,
          [agentId]: {
            status: 'error',
            models: staticModels(agentId),
            error: (error as { message?: string })?.message ?? String(error),
          },
        },
      }));
    }
  },
}));

export function modelEntry(byAgent: Record<string, ModelEntry>, agentId: string): ModelEntry {
  return byAgent[agentId] ?? EMPTY;
}
