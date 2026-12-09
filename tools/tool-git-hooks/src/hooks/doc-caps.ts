import { readFile } from 'node:fs/promises';

/**
 * Limits the orientation read before task selection. Detail belongs in a linked
 * runbook, spec or ADR. The index reached 207 lines before CI checked it.
 */
export const DOC_CAPS: readonly { file: string; maxLines: number }[] = [
  { file: 'LLM_README.md', maxLines: 150 },
];

export interface CapIssue {
  file: string;
  reason: string;
}

/**
 * A file that cannot be read is an issue, not a pass. Returning null there
 * would make an unreadable doc indistinguishable from one within its cap.
 */
export async function checkCap(file: string, maxLines: number): Promise<CapIssue | null> {
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch (e: unknown) {
    return {
      file,
      reason: `could not be read (${e instanceof Error ? e.message : String(e)}), so its line cap could not be checked`,
    };
  }
  const lines = raw.split('\n').length - (raw.endsWith('\n') ? 1 : 0);
  if (lines <= maxLines) return null;
  return {
    file,
    reason:
      `${String(lines)} lines, capped at ${String(maxLines)}. ` +
      'Move detail into a linked runbook, spec or ADR rather than raising the cap.',
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const issues: CapIssue[] = [];
  if (args.length > 0) {
    if (args.length !== 2 || args[0] !== '--changed-intents')
      throw new Error('Usage: doc-caps.ts [--changed-intents <base-sha>]');
    const { checkChangedIntents } = await import('./intent-cap');
    issues.push(...checkChangedIntents(args[1]));
  }
  for (const { file, maxLines } of DOC_CAPS) {
    const issue = await checkCap(file, maxLines);
    if (issue) issues.push(issue);
  }
  if (issues.length > 0) {
    console.error('[tool-git-hooks] doc-caps failed:');
    for (const i of issues) console.error(`  ${i.file}: ${i.reason}`);
    process.exit(1);
  }
}

if (import.meta.main) {
  void main();
}
