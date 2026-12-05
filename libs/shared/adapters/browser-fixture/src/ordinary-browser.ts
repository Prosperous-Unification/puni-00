import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createInterrupts, type Interrupt, type SubscribeInterrupts } from '@shared/bun-output';

import { createOrdinaryFixture } from './index';

export const ordinaryBrowserConfig = 'apps/wbs/fe-01/playwright.config.ts';

class UnsettledBrowser extends Error {}

async function runPlaywright(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  subscribe: SubscribeInterrupts,
): Promise<void> {
  let child: Bun.Subprocess | undefined;
  const signalState: { first?: Interrupt; escalated: boolean; failure?: { cause: unknown } } = {
    escalated: false,
  };
  const observed = () => signalState.first;
  let shutdown: ReturnType<typeof setTimeout> | undefined;
  // Proof: wrapper-only SIGTERM bypassed release in ordinary-browser-custody.test.ts.
  const unsubscribe = subscribe((signal) => {
    if (signalState.first !== undefined) return;
    signalState.first = signal;
    const running = child;
    if (running === undefined) return;
    try {
      running.kill(signal);
    } catch (cause) {
      signalState.failure = { cause };
    }
    shutdown = setTimeout(() => {
      signalState.escalated = true;
      try {
        running.kill('SIGKILL');
      } catch (cause) {
        signalState.failure ??= { cause };
      }
    }, 15_000);
  });
  try {
    const pending = observed();
    if (pending !== undefined) throw new Error('Ordinary Playwright interrupted by ' + pending);
    const packagePath = fileURLToPath(import.meta.resolve('playwright/package.json'));
    const playwright = join(dirname(packagePath), 'cli.js');
    let exitCode: number;
    try {
      child = Bun.spawn(
        [process.execPath, playwright, 'test', '--config', ordinaryBrowserConfig, ...args],
        { env, stdout: 'inherit', stderr: 'inherit' },
      );
      exitCode = await child.exited;
    } catch (cause) {
      throw new UnsettledBrowser('Cannot observe ordinary Playwright settlement', { cause });
    }
    if (signalState.escalated || signalState.failure !== undefined) {
      throw new UnsettledBrowser('Ordinary Playwright did not complete graceful cancellation', {
        cause: signalState.failure?.cause,
      });
    }
    const interruption = observed();
    if (interruption !== undefined)
      throw new Error('Ordinary Playwright interrupted by ' + interruption);
    if (exitCode !== 0) throw new Error('Ordinary Playwright exited ' + String(exitCode));
  } finally {
    if (shutdown !== undefined) clearTimeout(shutdown);
    unsubscribe();
  }
}

/** Run the ordinary Playwright entry and accept its status only after fixture release. */
export async function runOrdinaryBrowser(
  args: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const interrupts = createInterrupts('Ordinary Browser');
  const lifecycle: { interruption?: Interrupt } = {};
  interrupts.subscribe((signal) => {
    lifecycle.interruption ??= signal;
  });
  try {
    const fixture = await createOrdinaryFixture();
    let failure: { cause: unknown } | undefined;
    function observeInterruption(): void {
      // Proof: holding rmdir while delivering SIGTERM previously returned success.
      if (lifecycle.interruption !== undefined)
        failure ??= {
          cause: new Error('Ordinary Browser interrupted by ' + lifecycle.interruption),
        };
    }
    try {
      await runPlaywright(
        args,
        { ...env, E2E_TEST_DATABASE: fixture.database },
        interrupts.subscribe,
      );
    } catch (cause) {
      if (cause instanceof UnsettledBrowser) {
        const retained =
          'Ordinary Browser process custody is unconfirmed; retained ' + fixture.database;
        try {
          await fixture.retain();
        } catch (cleanup) {
          throw new AggregateError([cause, cleanup], retained, { cause: cleanup });
        }
        throw new Error(retained, { cause });
      }
      failure = { cause };
    }
    try {
      await fixture.release();
    } catch (cause) {
      observeInterruption();
      if (failure === undefined) throw cause;
      throw new AggregateError(
        [failure.cause, cause],
        'Ordinary Playwright and fixture release failed',
        { cause },
      );
    }
    observeInterruption();
    if (failure !== undefined) throw failure.cause;
  } finally {
    interrupts.dispose();
  }
}

if (import.meta.main) await runOrdinaryBrowser(process.argv.slice(2));
