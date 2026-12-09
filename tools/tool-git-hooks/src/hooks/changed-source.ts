import { execFileSync } from 'node:child_process';

export function git(...args: string[]): string {
  return execFileSync('git', ['--no-replace-objects', '--literal-pathspecs', ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

/** Maps unchanged lines and aligned replacements to the previous Git blob.
 * Callers compare syntax at the mapped position before treating it as unchanged.
 */
export function mapLines(patch: string, count: number): Map<number, number> {
  const previous = new Map<number, number>();
  let before = 1,
    after = 1;
  for (const hunk of patch.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
    const oldCount = Number(hunk.at(2) ?? 1),
      newCount = Number(hunk.at(4) ?? 1);
    const oldStart = Number(hunk[1]) + Number(!oldCount);
    const newStart = Number(hunk[3]) + Number(!newCount);
    while (after < newStart) previous.set(after++, before++);
    if (oldCount === newCount)
      for (let index = 0; index < oldCount; index++)
        previous.set(newStart + index, oldStart + index);
    before = oldStart + oldCount;
    after = newStart + newCount;
  }
  while (after <= count) previous.set(after++, before++);
  return previous;
}
