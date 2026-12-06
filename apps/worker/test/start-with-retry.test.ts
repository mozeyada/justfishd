import { afterEach, describe, expect, it, vi } from 'vitest';

import { handleBossErrors, startWithRetry, type BossRuntime } from '../src/start-with-retry.js';

function fakeBoss(overrides: Partial<BossRuntime> = {}): BossRuntime & {
  listeners: Array<(error: Error) => void>;
} {
  const listeners: Array<(error: Error) => void> = [];
  return {
    on: (_event: 'error', listener: (error: Error) => void) => {
      listeners.push(listener);
    },
    start: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    ...overrides,
    listeners,
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('handleBossErrors', () => {
  it('logs pg-boss errors instead of crashing the process', () => {
    const boss = fakeBoss();
    const writeError = vi.fn<(message: string) => void>();

    handleBossErrors(boss, writeError);

    const listener = boss.listeners[0];
    if (listener === undefined) {
      throw new Error('expected an error listener');
    }
    listener(new Error('terminating connection due to administrator command'));
    expect(writeError).toHaveBeenCalledWith(
      expect.stringContaining('terminating connection due to administrator command'),
    );
  });
});

describe('startWithRetry', () => {
  it('resolves on the first successful start', async () => {
    const start = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
    const boss = fakeBoss({ start });
    const writeError = vi.fn<(message: string) => void>();

    await startWithRetry(boss, writeError);

    expect(start).toHaveBeenCalledTimes(1);
    expect(writeError).not.toHaveBeenCalled();
  });

  it('retries a rejected start and logs each failure', async () => {
    vi.useFakeTimers();
    const start = vi
      .fn<() => Promise<void>>()
      .mockRejectedValueOnce(new Error('connect ECONNREFUSED'))
      .mockRejectedValueOnce(new Error('connect ECONNREFUSED'))
      .mockResolvedValueOnce(undefined);
    const boss = fakeBoss({ start });
    const writeError = vi.fn<(message: string) => void>();

    const started = startWithRetry(boss, writeError);
    await vi.advanceTimersByTimeAsync(3000);
    await vi.advanceTimersByTimeAsync(3000);
    await started;

    expect(start).toHaveBeenCalledTimes(3);
    expect(writeError).toHaveBeenCalledTimes(2);
    expect(writeError.mock.calls[0]?.[0]).toContain('attempt 1/5');
    expect(writeError.mock.calls[1]?.[0]).toContain('attempt 2/5');
  });

  it('gives up after the configured attempts and rethrows', async () => {
    vi.useFakeTimers();
    const start = vi.fn<() => Promise<void>>().mockRejectedValue(new Error('connect ECONNREFUSED'));
    const boss = fakeBoss({ start });
    const writeError = vi.fn<(message: string) => void>();

    const started = startWithRetry(boss, writeError, 3, 1000);
    const expectation = expect(started).rejects.toThrow('connect ECONNREFUSED');
    await vi.advanceTimersByTimeAsync(1000);
    await vi.advanceTimersByTimeAsync(1000);
    await expectation;

    expect(start).toHaveBeenCalledTimes(3);
    expect(writeError).toHaveBeenCalledTimes(2);
    expect(writeError.mock.calls[1]?.[0]).toContain('attempt 2/3');
  });
});
