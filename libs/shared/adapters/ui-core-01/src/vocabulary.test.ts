import { readFile } from 'node:fs/promises';

import { describe, expect, it } from 'bun:test';
import postcss from 'postcss';

import { readCustomProperties, vocabularyTokens } from './testing';

const vocabulary = await readFile(new URL('./vocabulary.css', import.meta.url), 'utf8');

const COLOR_TOKENS = [
  '--background',
  '--foreground',
  '--card',
  '--card-foreground',
  '--popover',
  '--popover-foreground',
  '--primary',
  '--primary-foreground',
  '--secondary',
  '--secondary-foreground',
  '--muted',
  '--muted-foreground',
  '--accent',
  '--accent-foreground',
  '--destructive',
  '--destructive-foreground',
  '--border',
  '--input',
  '--ring',
  '--control-edge',
] as const;

describe('the vocabulary', () => {
  it('binds every utility to its kit token and preserves the WBS radius scale', () => {
    const bindings: string[] = [];
    postcss.parse(vocabulary).walkAtRules('theme', (block) => {
      if (block.params !== 'inline') return;
      if (!block.nodes) throw new Error('@theme inline must contain declarations');
      for (const declaration of block.nodes) {
        if (declaration.type === 'comment') continue;
        if (declaration.type !== 'decl')
          throw new Error(`unexpected ${declaration.type} inside @theme inline`);
        const priority = declaration.important ? ' !important' : '';
        bindings.push(`${declaration.prop}: ${declaration.value}${priority}`);
      }
    });

    // Proof: mixing literal red into --color-background, swapping font tokens, or changing the
    // historical --radius-sm offset independently fails this assertion on the shipped stylesheet.
    expect(bindings.sort()).toEqual(
      [
        '--font-sans: var(--font-body)',
        '--font-heading: var(--font-display)',
        ...COLOR_TOKENS.map((token) => `--color-${token.slice(2)}: var(${token})`),
        '--radius-sm: calc(var(--radius) - 4px)',
        '--radius-md: calc(var(--radius) - 2px)',
        '--radius-lg: var(--radius)',
        '--radius-xl: calc(var(--radius) + 4px)',
      ].sort(),
    );
  });

  it('names exactly the tokens a kit must assign', () => {
    expect(vocabularyTokens(vocabulary)).toEqual([
      '--font-body',
      '--font-display',
      ...COLOR_TOKENS,
      '--radius',
    ]);
  });

  it('reads only top-level tokens that apply without a selector or media condition', () => {
    const css = [
      ':root { --surface: old; --foreground: var(--ink, "a;b"); }',
      ':root { --surface: active !important; .child { --child: nested; } }',
      '@media print { :root { --surface: paper; } .dark { --ink: black; } }',
      'main :root { --surface: descendant; }',
    ].join('\n');
    expect([...readCustomProperties(css, ':root')]).toEqual([
      ['--surface', 'active !important'],
      ['--foreground', 'var(--ink, "a;b")'],
    ]);
    expect(() => readCustomProperties(css, '.dark')).toThrow('no block opens with .dark');
  });

  it('keeps the file to the one theme block', () => {
    expect(() => readCustomProperties(vocabulary, ':root')).toThrow('no block opens with :root');
  });
});
