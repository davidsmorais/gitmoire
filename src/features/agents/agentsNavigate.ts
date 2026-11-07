let toAgents: (() => void) | null = null;

export function setAgentsNavigate(fn: (() => void) | null): void {
  toAgents = fn;
}

export function navigateToAgents(): void {
  toAgents?.();
}
