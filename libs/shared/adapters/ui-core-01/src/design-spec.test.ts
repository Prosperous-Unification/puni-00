import { readdir, readFile } from 'node:fs/promises';

import { describe, expect, it } from 'bun:test';
import postcss from 'postcss';

const here = new URL('./', import.meta.url);
const designSpec = await readFile(new URL('../DESIGN.md', here), 'utf8');
const siblings = await readdir(new URL('../../', here), { withFileTypes: true });
const kits = siblings.filter((entry) => entry.isDirectory() && /^ui-(?!core-)/.test(entry.name));

describe('the kit catalogue', () => {
  it('names every kit beside core', () => {
    expect(kits.length).toBeGreaterThan(0);
    const aliases = kits.map(({ name }) => '@ui/' + name.slice('ui-'.length));
    // Proof: deleting the SaaS catalogue row exposed its missing alias.
    expect(aliases.filter((alias) => !designSpec.includes('`' + alias + '`'))).toEqual([]);
  });

  it('reserves the core brand constants throughout every kit stylesheet', async () => {
    const overrides: string[] = [];
    for (const { name } of kits) {
      const theme = await readFile(new URL('../../' + name + '/src/theme.css', here), 'utf8');
      postcss.parse(theme).walkDecls(/^--brand-/, (declaration) => {
        overrides.push(name + ' ' + declaration.prop);
      });
    }
    // Proof: the old palette-only check accepted --brand-paper in a nested print rule.
    expect(overrides).toEqual([]);
  });
});
