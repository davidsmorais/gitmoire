export interface TerminalInputTarget {
  send: ((data: string) => void) | null;
  pendingInput: string[];
}

export function sendTerminalInput(target: TerminalInputTarget, data: string): void {
  if (target.send) target.send(data);
  else target.pendingInput.push(data);
}

export function flushTerminalInput(target: TerminalInputTarget): void {
  const send = target.send;
  if (!send || target.pendingInput.length === 0) return;
  const pending = target.pendingInput;
  target.pendingInput = [];
  for (const data of pending) send(data);
}
