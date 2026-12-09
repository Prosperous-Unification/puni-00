import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { parseArgs, stripVTControlCharacters } from 'node:util';

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Recognize only the generic artifact dispatcher's explicit list of alternatives. */
function missingArchive(stdout: string, stderr: string) {
  let message: string;
  if (stdout && !stderr) {
    let reply: unknown;
    try {
      reply = JSON.parse(stdout);
    } catch {
      return false;
    }
    if (!record(reply) || !Array.isArray(reply['status']) || reply['status'].length !== 1)
      return false;
    const issue: unknown = reply['status'][0];
    if (
      !record(issue) ||
      issue['severity'] !== 'error' ||
      issue['code'] !== 'change_error' ||
      typeof issue['message'] !== 'string'
    )
      return false;
    message = issue['message'];
  } else if (stderr && !stdout) {
    message = stripVTControlCharacters(stderr).replace(/^(?:✖ )?Error: /, '');
  } else {
    return false;
  }
  return (
    /^Artifact 'archive' not found in schema '[^'\n]+'\. Valid artifacts:(?:\n {2}[\w-]+)+$/.test(
      message,
    ) && !message.split('\n').includes('  archive')
  );
}

// In 1.14.3 an unreadable config returns exit zero and an envelope with the affected fields omitted.
const discardedInput =
  /^(?:Warning: could not parse (?:.*[/\\])?openspec[/\\]config\.ya?ml \(.+\); ignoring it\.|openspec\/config.yaml is not a valid YAML object|Ignoring context field|Invalid '(?:context|operations|operations\.archive)' field in config|(?:Guidance|Some guidance) for operation 'archive' (?:must be|are empty))/m;

/** Read archive instructions for the selected change and keep the native envelope and diagnostics. */
function readInputs() {
  const { values } = parseArgs({
    options: { change: { type: 'string' }, store: { type: 'string' } },
  });
  if (!values.change?.trim() || (values.store !== undefined && !values.store.trim()))
    throw new Error('Expected --change <name> and optionally --store <id>');
  const command = ['openspec', 'instructions', 'archive', '--change', values.change, '--json'];
  if (values.store !== undefined) command.push('--store', values.store);
  const invoked = spawnSync('openspec', command.slice(1), {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (invoked.error)
    throw new Error(command.join(' ') + '\n' + invoked.error.message, { cause: invoked.error });
  const stdout = invoked.stdout.trim();
  const stderr = invoked.stderr.trim();
  const diagnostic = [stdout, stderr].filter(Boolean).join('\n');
  if (invoked.signal || invoked.status !== 0) {
    if (invoked.status === 1 && !invoked.signal && missingArchive(stdout, stderr))
      return { status: 'unavailable', command, diagnostic };
    throw new Error(
      [command.join(' '), invoked.signal ?? `exit ${String(invoked.status)}`, diagnostic]
        .filter(Boolean)
        .join('\n'),
    );
  }
  if (discardedInput.test(stripVTControlCharacters(stderr)))
    throw new Error(command.join(' ') + '\n' + stderr);
  try {
    const inputs: unknown = JSON.parse(stdout);
    if (!record(inputs)) throw new Error('Expected archive inputs to be a JSON object');
    if (
      Array.isArray(inputs['status']) &&
      inputs['status'].some((issue: unknown) => record(issue) && issue['severity'] === 'error')
    )
      throw new Error(stdout);
    if ('context' in inputs && typeof inputs['context'] !== 'string')
      throw new Error('Expected string context');
    if (
      'operationGuidance' in inputs &&
      !(
        Array.isArray(inputs['operationGuidance']) &&
        inputs['operationGuidance'].every((entry: unknown) => typeof entry === 'string')
      )
    )
      throw new Error('Expected operationGuidance to be an array of strings');
    return stderr
      ? { status: 'review', inputs, diagnostic: stderr }
      : { status: 'available', inputs };
  } catch (error) {
    throw new Error(
      `${command.join(' ')}\nInvalid archive inputs: ${error instanceof Error ? error.message : String(error)}` +
        (stderr ? `\n${stderr}` : ''),
      { cause: error },
    );
  }
}

try {
  writeFileSync(1, JSON.stringify(readInputs()) + '\n');
} catch (error) {
  writeFileSync(2, (error instanceof Error ? error.message : String(error)) + '\n');
  process.exitCode = 1;
}
