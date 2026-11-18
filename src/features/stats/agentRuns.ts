import type { AgentRunOutcome } from '@darkmagicstudios/core';
import { ipc } from '@/core/ipc';

export const agentRunId = (run: string, callsign: string): string => `${run}:${callsign}`;

const nowSecs = (): number => Math.floor(Date.now() / 1000);

const fireAndForget = (send: () => Promise<void>): void => {
  try {
    send().catch(() => undefined);
  } catch {
    return;
  }
};

export const recordAgentRunStart = (input: { id: string; agent: string; repo: string; kind: string }): void =>
  fireAndForget(() =>
    ipc.agentRunRecord({ ...input, startedAt: nowSecs(), endedAt: null, outcome: 'running' }),
  );

export const recordAgentRunEnd = (id: string, outcome: Exclude<AgentRunOutcome, 'running'>): void =>
  fireAndForget(() => ipc.agentRunFinish(id, outcome, nowSecs()));
