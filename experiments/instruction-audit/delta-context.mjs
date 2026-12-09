import { deltaCapability } from './delta-path.mjs';

/** A complete requirement paragraph or scenario together with its governing paragraph. */
export function parseDeltaBlocks(path, source) {
  const capability = deltaCapability(path) ?? /^openspec\/specs\/(.+)\/spec\.md$/.exec(path)?.[1];
  const lines = source.split(/\r?\n/);
  const blocks = [];
  let operation = '';
  let fence = '';
  let requirement;
  let block;
  for (const [offset, line] of lines.entries()) {
    const delimiter = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence || delimiter) {
      if (block) block.lines.push(line);
      if (!fence) fence = delimiter[1];
      else if (delimiter?.[1].startsWith(fence) && !delimiter[2].trim()) fence = '';
      continue;
    }
    if (/^##\s/.test(line)) {
      operation = line.trim();
      requirement = undefined;
      block = undefined;
    } else if (/^###\s+Requirement\s*:/i.test(line)) {
      block = { line: offset + 1, operation, heading: line, scenario: '', lines: [] };
      requirement = block;
      blocks.push(block);
    } else if (/^####\s+Scenario\s*:/i.test(line) && requirement) {
      block = {
        line: offset + 1,
        operation,
        heading: requirement.heading,
        scenario: line,
        requirement,
        lines: [],
      };
      blocks.push(block);
    } else if (/^#{1,3}\s/.test(line)) {
      requirement = undefined;
      block = undefined;
    }
    if (block) block.lines.push(line);
  }
  for (const entry of blocks) {
    entry.source = entry.lines.join('\n').replace(/\n+$/u, '');
    entry.key = JSON.stringify([
      capability,
      entry.heading,
      entry.requirement?.source ?? '',
      entry.scenario,
      entry.source,
    ]);
  }
  return blocks;
}
