import { describe, expect, it } from 'vitest';
import {
  OpenCodeOutputTail,
  OPENCODE_OUTPUT_TAIL_CHARS,
  blockOpenCodeRestartLoop,
  freshOpenCodeRestartState,
  opencodeSelfUpdateExitSignal,
  planOpenCodeAutoRestart,
  stripTerminalAnsi,
} from '@/features/agents/opencodeSelfUpdate';

const ALT_ENTER = '\x1b[?1049h';

const ALT_EXIT = '\x1b[?1049l';

describe('opencode self-update detection', () => {
  it('matches OpenCode epilogue wording with ANSI styling after alternate-screen exit', () => {
    const tail = new OpenCodeOutputTail();
    tail.append(
      `${ALT_EXIT}  \x1b[90mRun \x1b[0m\x1b[1mopencode\x1b[0m\x1b[90m to use \x1b[0m\x1b[1m2.0.21\x1b[0m\n`,
    );
    expect(stripTerminalAnsi(tail.snapshotForSignal())).toBe('Run opencode to use 2.0.21');
    expect(opencodeSelfUpdateExitSignal(tail.snapshotForSignal())).toBe(true);
  });

  it('detects the signal when the line is split across PTY chunks', () => {
    const tail = new OpenCodeOutputTail(256);
    tail.append(`noise\n${ALT_EXIT}  \x1b[90mRun `);
    tail.append('\x1b[0m\x1b[1mopencode');
    tail.append('\x1b[0m\x1b[90m to use \x1b[0m\x1b[1m3.4.5\x1b[0m\n');
    expect(opencodeSelfUpdateExitSignal(tail.snapshotForSignal())).toBe(true);
  });

  it('ignores normal exit output without the epilogue', () => {
    const tail = new OpenCodeOutputTail();
    tail.append(`${ALT_EXIT}Thanks for using OpenCode\nSession closed\n`);
    expect(opencodeSelfUpdateExitSignal(tail.snapshotForSignal())).toBe(false);
  });

  it('ignores epilogue wording inside the TUI before alternate-screen exit', () => {
    const tail = new OpenCodeOutputTail();
    tail.append('user: Run opencode to use 2.0\n');
    tail.append('assistant: done\n');
    tail.append(`${ALT_EXIT}bye\n`);
    expect(opencodeSelfUpdateExitSignal(tail.snapshotForSignal())).toBe(false);
  });

  it('does not treat a partial line in chat as the epilogue', () => {
    const tail = new OpenCodeOutputTail();
    tail.append(`${ALT_EXIT}please Run opencode to use 9.9.9 thanks\n`);
    expect(opencodeSelfUpdateExitSignal(tail.snapshotForSignal())).toBe(false);
  });

  it('keeps post-alternate-screen text when the 8 KiB tail drops the marker', () => {
    const tail = new OpenCodeOutputTail(64);
    tail.append(`${'x'.repeat(40)}${ALT_EXIT}Run opencode to use 1.2.3\n`);
    tail.append('y'.repeat(80));
    expect(tail.snapshot().includes(ALT_EXIT)).toBe(false);
    expect(opencodeSelfUpdateExitSignal(tail.snapshotForSignal())).toBe(true);
  });

  it('matches the epilogue in the last lines when no alternate-screen sequences were seen', () => {
    const tail = new OpenCodeOutputTail();
    tail.append('noise\n');
    tail.append('Run opencode to use 8.8.8\n');
    expect(tail.hasAlternateScreenEnter()).toBe(false);
    expect(tail.hasAlternateScreenExit()).toBe(false);
    expect(opencodeSelfUpdateExitSignal(tail.snapshotForSignal())).toBe(true);
  });

  it('fails closed when alternate-screen enter was seen without exit', () => {
    const tail = new OpenCodeOutputTail();
    tail.append(`${ALT_ENTER}Run opencode to use 8.8.8\n`);
    expect(tail.hasAlternateScreenEnter()).toBe(true);
    expect(tail.hasAlternateScreenExit()).toBe(false);
    expect(tail.snapshotForSignal()).toBe('');
    expect(opencodeSelfUpdateExitSignal(tail.snapshotForSignal())).toBe(false);
  });

  it('matches when alternate-screen exit is split across PTY chunks', () => {
    const tail = new OpenCodeOutputTail();
    tail.append(ALT_ENTER);
    tail.append('\x1b[?10');
    tail.append(`49lRun opencode to use 2.0.21\n`);
    expect(tail.hasAlternateScreenEnter()).toBe(true);
    expect(tail.hasAlternateScreenExit()).toBe(true);
    expect(opencodeSelfUpdateExitSignal(tail.snapshotForSignal())).toBe(true);
  });

  it('fails closed when alternate-screen enter is split and exit never arrives', () => {
    const tail = new OpenCodeOutputTail();
    tail.append('\x1b[?10');
    tail.append('49hRun opencode to use 2.0\n');
    expect(tail.hasAlternateScreenEnter()).toBe(true);
    expect(tail.hasAlternateScreenExit()).toBe(false);
    expect(opencodeSelfUpdateExitSignal(tail.snapshotForSignal())).toBe(false);
  });
});

describe('opencode auto-restart guard', () => {
  it('allows restart when the exit signal is present and loop guard is clear', () => {
    const first = planOpenCodeAutoRestart(freshOpenCodeRestartState(), true, 1000);
    expect(first.restart).toBe(true);
    expect(first.state.restartedAt).toBe(1000);
  });

  it('allows another restart after the quick-exit window', () => {
    const prior = { restartedAt: 10_000 };
    const plan = planOpenCodeAutoRestart(prior, true, 20_000);
    expect(plan.restart).toBe(true);
    expect(blockOpenCodeRestartLoop(prior, 20_000)).toBe(false);
  });

  it('does not restart on a normal quit even after a prior session', () => {
    const plan = planOpenCodeAutoRestart(freshOpenCodeRestartState(), false, 0);
    expect(plan.restart).toBe(false);
  });

  it('blocks a quick re-exit after the auto-restart', () => {
    const restarted = { restartedAt: 10_000 };
    expect(blockOpenCodeRestartLoop(restarted, 11_000)).toBe(true);
    expect(planOpenCodeAutoRestart(restarted, true, 11_000).restart).toBe(false);
    expect(blockOpenCodeRestartLoop(restarted, 20_000)).toBe(false);
  });
});

describe('opencode tail sizing', () => {
  it('caps the rolling tail at 8 KiB', () => {
    const tail = new OpenCodeOutputTail(OPENCODE_OUTPUT_TAIL_CHARS);
    tail.append('a'.repeat(OPENCODE_OUTPUT_TAIL_CHARS + 500));
    expect(tail.snapshot().length).toBe(OPENCODE_OUTPUT_TAIL_CHARS);
  });
});
