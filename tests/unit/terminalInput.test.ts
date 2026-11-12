import { describe, expect, it } from 'vitest';
import {
  flushTerminalInput,
  sendTerminalInput,
  type TerminalInputTarget,
} from '@/features/terminal/inputBuffer';

function target(): TerminalInputTarget {
  return { send: null, pendingInput: [] };
}

describe('terminal input buffer', () => {
  it('sends immediately once the PTY is wired', () => {
    const sent: string[] = [];
    const session: TerminalInputTarget = { send: (data) => sent.push(data), pendingInput: [] };
    sendTerminalInput(session, 'd');
    expect(sent).toEqual(['d']);
    expect(session.pendingInput).toEqual([]);
  });

  it('holds keys typed before the PTY exists', () => {
    const session = target();
    sendTerminalInput(session, 'd');
    sendTerminalInput(session, 'i');
    expect(session.pendingInput).toEqual(['d', 'i']);
  });

  it('flushes held keys in order once send is assigned', () => {
    const sent: string[] = [];
    const session = target();
    sendTerminalInput(session, 'd');
    sendTerminalInput(session, 'i');
    sendTerminalInput(session, 'f');
    session.send = (data) => sent.push(data);
    flushTerminalInput(session);
    expect(sent).toEqual(['d', 'i', 'f']);
    expect(session.pendingInput).toEqual([]);
  });

  it('flushes once so keys are never delivered twice', () => {
    const sent: string[] = [];
    const session = target();
    sendTerminalInput(session, 'd');
    session.send = (data) => sent.push(data);
    flushTerminalInput(session);
    flushTerminalInput(session);
    expect(sent).toEqual(['d']);
  });

  it('does nothing while send is still missing', () => {
    const session = target();
    sendTerminalInput(session, 'd');
    flushTerminalInput(session);
    expect(session.pendingInput).toEqual(['d']);
  });
});
