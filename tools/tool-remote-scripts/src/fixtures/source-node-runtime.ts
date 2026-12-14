import { realpath } from 'node:fs/promises';
import { join, resolve } from 'node:path';

/** Explicit local program-test runtime; never changes the fixed production source command or installs a tool. */
export async function sourceNodeTestRuntime(): Promise<string> {
  const requested = process.env['SOURCE_NODE_TEST_BINARY'] ?? Bun.which('node');
  if (!requested?.startsWith('/'))
    throw new Error('source Node program test requires an installed absolute Node binary');
  const resolved = await realpath(requested);
  if (!resolved.endsWith('/node'))
    throw new Error(
      'source Node program test requires the actual Node binary, not a tool-manager shim; set SOURCE_NODE_TEST_BINARY',
    );
  return resolved;
}

/** Pin the checkout and fixture after mounting the private device and process trees. */
export function sourceNodeTestCommand(
  directory: string,
  fixture: 'source-inner-program-child.test.ts' | 'source-inner-transport-child.test.ts',
): string[] {
  const checkout = resolve(import.meta.dir, '../../../..');
  const project = join(checkout, 'tools/tool-remote-scripts');
  const testFile = join(project, 'test', fixture);
  return [
    '/usr/bin/bwrap',
    '--die-with-parent',
    '--new-session',
    '--unshare-user',
    '--uid',
    '1000',
    '--gid',
    '1000',
    '--unshare-pid',
    '--ro-bind',
    '/',
    '/',
    '--dev',
    '/dev',
    '--proc',
    '/proc',
    '--ro-bind',
    checkout,
    checkout,
    '--bind',
    directory,
    directory,
    '--chdir',
    project,
    '--',
    process.execPath,
    'test',
    testFile,
  ];
}
