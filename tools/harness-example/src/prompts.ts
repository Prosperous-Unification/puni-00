import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const NUMBERED = /^(\d+)\./;

/** Returns the newest numbered prompt. Ambiguous directories and blank selected prompts throw. */
export async function readLatestPrompt(dir: string): Promise<{ file: string; text: string }> {
  const entries = (await readdir(dir)).filter((name) => !name.startsWith('.'));
  const filesByNumber = new Map<bigint, string>();
  let best: { file: string; number: bigint } | null = null;
  for (const file of entries) {
    const match = NUMBERED.exec(file);
    if (!match?.[1]) throw new Error(`prompt file without a leading number: ${file}`);
    const number = BigInt(match[1]);
    const previous = filesByNumber.get(number);
    if (previous !== undefined) {
      throw new Error(`two prompt files share number ${match[1]}: ${previous}, ${file}`);
    }
    filesByNumber.set(number, file);
    if (best === null || number > best.number) best = { file, number };
  }
  if (best === null) throw new Error(`no prompt files in ${dir}`);
  const text = (await readFile(path.join(dir, best.file), 'utf8')).trim();
  if (!text) throw new Error(`prompt file is empty: ${best.file}`);
  return { file: best.file, text };
}
