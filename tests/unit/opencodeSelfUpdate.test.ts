import { describe, expect, it } from 'vitest';
import {
  OpenCodeOutputTail,
  blockOpenCodeRestartLoop,
  freshOpenCodeRestartState,
  opencodeSelfUpdateExitSignal,
  planOpenCodeAutoRestart,
  stripTerminalAnsi,
} from '@/features/agents/opencodeSelfUpdate';

describe('opencode self-update detection', () => {
  it('matches OpenCode epilogue wording with ANSI styling', () => {
    const raw =
      '  \x1b[90mRun \x1b[0m\x1b[1mopencode\x1b[0m\x1b[90m to use \x1b[0m\x1b[1m2.0.21\x1b[0m\n';
    expect(stripTerminalAnsi(raw)).toBe('Run opencode to use 2.0.21');
    expect(opencodeSelfUpdateExitSignal(raw)).toBe(true);
  });

  it('detects the signal when the line is split across PTY chunks', () => {
    const tail = new OpenCodeOutputTail(256);
    tail.append('noise\n  \x1b[90mRun ');
    tail.append('\x1b[0m\x1b[1mopencode');
    tail.append('\x1b[0m\x1b[90m to use \x1b[0m\x1b[1m3.4.5\x1b[0m\n');
    expect(opencodeSelfUpdateExitSignal(tail.snapshot())).toBe(true);
  });

  it('ignores normal exit output without the epilogue', () => {
    const tail = new OpenCodeOutputTail();
    tail.append('Thanks for using OpenCode\n');
    tail.append('Session closed\n');
    expect(opencodeSelfUpdateExitSignal(tail.snapshot())).toBe(false);
  });
});

describe('opencode auto-restart guard', () => {
  it('allows one automatic restart when the exit signal is present', () => {
    const start = freshOpenCodeRestartState();
    const first = planOpenCodeAutoRestart(start, true, 1000);
    expect(first.restart).toBe(true);
    expect(first.state.consumedAutoRestart).toBe(true);

    const second = planOpenCodeAutoRestart(first.state, true, 1500);
    expect(second.restart).toBe(false);
    expect(second.state).toEqual(first.state);
  });

  it('does not restart on a normal quit even after a prior session', () => {
    const plan = planOpenCodeAutoRestart(freshOpenCodeRestartState(), false, 0);
    expect(plan.restart).toBe(false);
  });

  it('marks a quick re-exit after the auto-restart as a loop guard hit', () => {
    const restarted = { consumedAutoRestart: true, restartedAt: 10_000 };
    expect(blockOpenCodeRestartLoop(restarted, 11_000)).toBe(true);
    expect(blockOpenCodeRestartLoop(restarted, 20_000)).toBe(false);
  });
});