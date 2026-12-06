import { errorMessage } from './error-message.js';

export interface BossRuntime {
  on(event: 'error', listener: (error: Error) => void): unknown;
  start(): Promise<unknown>;
}

export const START_ATTEMPTS = 5;
export const START_RETRY_DELAY_MS = 3000;

// Without an 'error' listener, an admin-terminated or dropped connection
// (e.g. Railway restarting Postgres mid-poll) crashes the process with an
// unhandled 'error' event. pg-boss keeps polling and reconnects on its own.
export function handleBossErrors(boss: BossRuntime, writeError: (message: string) => void): void {
  boss.on('error', (error: Error) => {
    writeError(`pg-boss error (polling continues): ${error.message}`);
  });
}

export async function startWithRetry(
  boss: BossRuntime,
  writeError: (message: string) => void,
  attempts = START_ATTEMPTS,
  delayMs = START_RETRY_DELAY_MS,
): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await boss.start();
      return;
    } catch (error: unknown) {
      if (attempt >= attempts) {
        throw error;
      }
      writeError(
        `pg-boss start failed (attempt ${attempt}/${attempts}): ${errorMessage(error)}; retrying in ${delayMs}ms`,
      );
      await new Promise<void>((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
