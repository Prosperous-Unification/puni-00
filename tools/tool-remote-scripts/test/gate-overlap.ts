import { gateWbsComplete, populated, settle } from './host-qualification';

interface Workload {
  readonly argv: string[];
  readonly env: NodeJS.ProcessEnv;
  readonly scope: string;
}

const grace = 1500;
const drain = 3000;

/** Start a process in its assigned cgroup before executing its test command. */
export function scopedCommand(scope: string, argv: string[]): string[] {
  return [
    '/bin/sh',
    '-ec',
    'printf "%s\\n" "$$" > "$1/cgroup.procs"; shift; exec "$@"',
    'sh',
    scope,
    ...argv,
  ];
}

async function stream(reader: ReadableStreamDefaultReader<Uint8Array>) {
  const decoder = new TextDecoder();
  let tail = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return tail + decoder.decode();
    const chunk = decoder.decode(value, { stream: true });
    process.stdout.write(chunk);
    tail = (tail + chunk).slice(-65536);
  }
}

/** Joins the two direct processes, their output, and the owned descendants before reporting success. */
export async function runOverlap(
  scope: string,
  remote: Workload,
  ordinary: Workload,
  mode: 'storage' | 'independent' = 'storage',
): Promise<string> {
  const controller = new AbortController();
  const children = new Set<Bun.Subprocess>();
  const failures: unknown[] = [];
  let escalation: Promise<void> | undefined;
  let remoteInput: Bun.FileSink | undefined;

  function signalChildren(signal: 'SIGTERM' | 'SIGKILL') {
    for (const child of children) {
      if (child.exitCode !== null || child.signalCode !== null) continue;
      try {
        child.kill(signal);
      } catch (cause) {
        failures.push(cause);
      }
    }
  }

  function stop() {
    // A direct bootstrap may still be outside the group when the first peer fails.
    signalChildren('SIGTERM');
    escalation = Bun.sleep(grace).then(async () => {
      signalChildren('SIGKILL');
      try {
        await settle(scope);
      } catch (cause) {
        failures.push(cause);
      }
    });
  }

  const terminate = () => {
    controller.abort(new Error('Gate overlap received SIGTERM'));
  };
  const interrupt = () => {
    controller.abort(new Error('Gate overlap received SIGINT'));
  };
  controller.signal.addEventListener('abort', stop, { once: true });
  process.on('SIGTERM', terminate);
  process.on('SIGINT', interrupt);

  async function run(workload: Workload, name: string, input = false) {
    try {
      controller.signal.throwIfAborted();
      const child = Bun.spawn(workload.argv, {
        env: workload.env,
        stdin: input ? 'pipe' : 'ignore',
        stdout: 'pipe',
        stderr: 'inherit',
      });
      children.add(child);
      if (input) remoteInput = child.stdin;
      const reader = child.stdout.getReader();
      let timeout: ReturnType<typeof setTimeout> | undefined;
      let eof = false;
      const output = stream(reader).then(
        (tail) => {
          eof = true;
          return tail;
        },
        (cause: unknown) => {
          controller.abort(cause);
          throw cause;
        },
      );
      const exit = child.exited
        .then((code) => {
          if (code !== 0 || child.signalCode !== null)
            throw new Error(
              `${name} exited ${String(code)} (signal=${child.signalCode ?? 'none'})`,
            );
          // Proof: removing this check let a survivor retain the pipe until the drain timeout.
          if (populated(workload.scope))
            throw new Error(`${name} left members in its gate scope after exit`);
        })
        .catch((cause: unknown) => {
          controller.abort(cause);
          throw cause;
        })
        .finally(() => {
          if (!eof) {
            timeout = setTimeout(() => {
              if (eof) return;
              controller.abort(new Error(`${name} output did not close after process exit`));
              void reader.cancel().catch((cause: unknown) => failures.push(cause));
            }, drain);
          }
        });
      try {
        const [exited, captured] = await Promise.allSettled([exit, output]);
        if (exited.status === 'rejected') throw exited.reason;
        if (captured.status === 'rejected') throw captured.reason;
        return captured.value;
      } finally {
        clearTimeout(timeout);
        reader.releaseLock();
        children.delete(child);
      }
    } catch (cause) {
      controller.abort(cause);
      throw cause;
    }
  }

  async function completeOrdinary() {
    await run(ordinary, mode === 'storage' ? 'WBS' : 'Workspace and Twilight');
    // Proof: using the Storage protocol for the late peers sent an unexpected byte to Remote rest.
    if (mode === 'independent') return;
    try {
      controller.signal.throwIfAborted();
      // Proof: withholding the completion byte made the native Remote peer reject its input.
      if (remoteInput?.write(Uint8Array.of(gateWbsComplete)) !== 1)
        throw new Error('Remote Storage release could not be sent');
      await remoteInput.end();
    } catch (cause) {
      controller.abort(cause);
      throw cause;
    }
  }

  try {
    const [remoteExit, ordinaryExit] = await Promise.allSettled([
      run(remote, 'Remote', mode === 'storage'),
      completeOrdinary(),
    ]);
    if (!controller.signal.aborted && populated(scope))
      controller.abort(
        new Error('The overlap cgroup remained populated after both workers exited'),
      );
    if (escalation !== undefined) {
      await escalation;
      // Stream initialization can fail after the native process starts.
      const pendingExits = await Promise.allSettled([...children].map((child) => child.exited));
      for (const exit of pendingExits) {
        if (exit.status === 'rejected') failures.push(exit.reason);
      }
    }
    if (failures.length)
      throw new AggregateError(
        [controller.signal.reason, ...failures],
        'Gate overlap cleanup failed',
      );
    controller.signal.throwIfAborted();
    if (remoteExit.status === 'rejected') throw remoteExit.reason;
    if (ordinaryExit.status === 'rejected') throw ordinaryExit.reason;
    return remoteExit.value;
  } finally {
    process.off('SIGTERM', terminate);
    process.off('SIGINT', interrupt);
    controller.signal.removeEventListener('abort', stop);
  }
}
