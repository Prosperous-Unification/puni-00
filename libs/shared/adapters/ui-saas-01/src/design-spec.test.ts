import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'bun:test';

import * as button from './button';
import * as card from './card';
import * as control from './control';
import { listPrimitives } from './exports.testing';
import * as kit from './index';
import * as input from './input';
import * as label from './label';
import * as modal from './modal';

const designSpec = await readFile(new URL('../DESIGN.md', import.meta.url), 'utf8');

describe('the kit catalogue', () => {
  it('has a design section for every exported primitive', () => {
    const primitives = listPrimitives();
    expect(primitives.length).toBeGreaterThan(0);
    const headings = new Set(designSpec.split('\n').filter((line) => line.startsWith('## ')));
    // Proof: deleting the Label heading failed on the missing Label section.
    expect(
      primitives.filter(({ name }) => !headings.has('## ' + name)).map(({ name }) => name),
    ).toEqual([]);
  });

  it('publishes the primitive modules and control helpers through the public kit entry', () => {
    const published = new Map<string, unknown>(Object.entries(kit));
    const missing: string[] = [];
    for (const source of [button, card, control, input, label, modal])
      for (const [name, exported] of Object.entries(source))
        if (!published.has(name) || published.get(name) !== exported) missing.push(name);
    // Proof: the old documentation tests passed after CardTitle and FIELD_LABEL_CLASS disappeared from the public entry; this check names both.
    expect(missing).toEqual([]);
  });
});
