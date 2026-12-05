import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync } from 'node:fs';
import { isAbsolute } from 'node:path';

// Proof: omitting MCP_TRUSTED_PROXY_HOPS admitted the actual incomplete environment.
const requiredKeys = [
  'PORT',
  'MCP_AUTH_MODE',
  'WBS_API_URL',
  'MCP_PUBLIC_URL',
  'MCP_SIGNING_KEY_CURRENT',
  'MCP_STORE_KEY_CURRENT',
  'MCP_STORE_PATH',
  'MCP_ACCESS_TOKEN_TTL',
  'MCP_TRUSTED_PROXY_HOPS',
] as const;

/** Opens once so the regular-file and permission checks apply to the bytes read. */
function readPreflightFile(
  path: string,
  label: string,
  privateEnvironment: boolean,
): string | null {
  let descriptor: number;
  try {
    // Proof: without nonblocking open, the CLI hung on the native FIFO until its test timeout.
    const flags = constants.O_RDONLY | constants.O_NONBLOCK;
    // Proof: following an environment symlink admitted the valid file behind it.
    descriptor = openSync(path, privateEnvironment ? flags | constants.O_NOFOLLOW : flags);
  } catch (cause: unknown) {
    // Proof: treating all failed opens as absence printed 0 for a mode-000 regular exposure file.
    if (cause instanceof Error && 'code' in cause && cause.code === 'ENOENT') {
      try {
        // Proof: accepting open ENOENT alone printed 0 for a dangling exposure marker.
        if (lstatSync(path, { throwIfNoEntry: false }) === undefined) return null;
      } catch (inspection: unknown) {
        throw new Error(`unreadable ${label}: ${path}`, { cause: inspection });
      }
    }
    throw new Error(`unreadable ${label}: ${path}`, { cause });
  }
  try {
    const file = fstatSync(descriptor);
    // Proof: omitting file kind read the native device marker instead of refusing its kind.
    if (!file.isFile()) throw new Error(`unreadable ${label}: ${path}`);
    // Proof: omitting this comparison admitted both 0644 and 01600 in the root CLI.
    if (privateEnvironment && (file.mode & 0o7777) !== 0o600)
      throw new Error(`MCP environment must have mode 600: ${path}`);
    try {
      return readFileSync(descriptor, 'utf8');
    } catch (cause: unknown) {
      throw new Error(`unreadable ${label}: ${path}`, { cause });
    }
  } finally {
    closeSync(descriptor);
  }
}

/** Preserves actual filesystem traversal relative to the captured caller. */
function callerPath(directory: string, operand: string): string {
  // Proof: lexical normalization checked a different environment through symlink/../ in each operand form.
  return isAbsolute(operand) ? operand : directory + '/' + operand;
}

/** Checks private MCP deployment settings and returns the persisted exposure verdict. */
export function preflightMcp(
  callerDirectory: string,
  environmentOperand: string,
  exposureOperand: string,
): 0 | 1 {
  const environmentPath = callerPath(callerDirectory, environmentOperand);
  const exposurePath = callerPath(callerDirectory, exposureOperand);
  const contents = readPreflightFile(environmentPath, 'MCP environment', true);
  // Proof: omitting this refusal lost the explicit missing-environment diagnostic.
  if (contents === null) throw new Error(`missing MCP environment: ${environmentPath}`);
  const lines = contents.split('\n');
  for (const key of requiredKeys) {
    const assignment = new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=`);
    const matches = lines.filter((line) => assignment.test(line));
    // Proof: separate omissions admitted a shadow export, an export-only line, or an empty value.
    const canonical = matches.at(0);
    if (
      matches.length !== 1 ||
      !canonical?.startsWith(key + '=') ||
      canonical.length <= key.length + 1
    )
      throw new Error(
        `MCP environment must contain exactly one non-empty ${key}=... assignment: ${environmentPath}`,
      );
  }
  // Proof: omitting the exact mount check accepted a relative MCP store.
  if (!lines.includes('MCP_STORE_PATH=/data/mcp-session.sqlite'))
    throw new Error(
      'MCP_STORE_PATH must appear exactly once as MCP_STORE_PATH=/data/mcp-session.sqlite',
    );

  const exposure = readPreflightFile(exposurePath, 'MCP exposure state', false);
  if (exposure === null) return 0;
  // Proof: omitting state decoding accepted a malformed CRLF marker.
  if (exposure.replace(/\n+$/u, '') !== 'enabled')
    throw new Error(`malformed MCP exposure state: ${exposurePath}`);
  return 1;
}
