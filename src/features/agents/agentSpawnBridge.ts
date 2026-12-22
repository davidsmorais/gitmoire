import { ipc, isTauri, listen } from '@/core/ipc';

export interface AgentSpawnBridge {
  ipc: typeof ipc;
  isTauri: typeof isTauri;
  listen: typeof listen;
}

export const agentSpawnBridge: AgentSpawnBridge = { ipc, isTauri, listen };

export function setAgentSpawnBridgeForTests(bridge: AgentSpawnBridge): void {
  agentSpawnBridge.ipc = bridge.ipc;
  agentSpawnBridge.isTauri = bridge.isTauri;
  agentSpawnBridge.listen = bridge.listen;
}

export function resetAgentSpawnBridgeForTests(): void {
  agentSpawnBridge.ipc = ipc;
  agentSpawnBridge.isTauri = isTauri;
  agentSpawnBridge.listen = listen;
}