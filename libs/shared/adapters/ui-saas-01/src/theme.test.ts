import { readFile } from 'node:fs/promises';

import { readCustomProperties, vocabularyTokens } from '@ui/core-01/testing';
import { describe, expect, it } from 'bun:test';

const here = new URL('./', import.meta.url);
const theme = await readFile(new URL('./theme.css', here), 'utf8');
const vocabulary = await readFile(new URL('../../ui-core-01/src/vocabulary.css', here), 'utf8');
const tokens = vocabularyTokens(vocabulary);

/** Vocabulary tokens that are not colours: assigned once, in the light block, never re-pointed. */
const PALETTE_INDEPENDENT = ['--radius', '--font-body', '--font-display'] as const;

/** The kit's own tokens beyond the vocabulary: the layer order every portal reads. */
const KIT_TOKENS = ['--layer-modal', '--layer-card', '--layer-card-ring', '--layer-toast'] as const;

/** Colours and radius from the WBS stylesheet at a1a33b2cc, plus the kit’s two generic faces. */
const WBS_LIGHT = {
  '--background': 'oklch(1 0 0)',
  '--foreground': 'oklch(0.129 0.042 264.695)',
  '--card': 'oklch(1 0 0)',
  '--card-foreground': 'oklch(0.129 0.042 264.695)',
  '--popover': 'oklch(1 0 0)',
  '--popover-foreground': 'oklch(0.129 0.042 264.695)',
  '--primary': 'oklch(0.208 0.042 265.755)',
  '--primary-foreground': 'oklch(0.984 0.003 247.858)',
  '--secondary': 'oklch(0.968 0.007 247.896)',
  '--secondary-foreground': 'oklch(0.208 0.042 265.755)',
  '--muted': 'oklch(0.968 0.007 247.896)',
  '--muted-foreground': 'oklch(0.554 0.046 257.417)',
  '--accent': 'oklch(0.968 0.007 247.896)',
  '--accent-foreground': 'oklch(0.208 0.042 265.755)',
  '--destructive': 'oklch(0.577 0.245 27.325)',
  '--destructive-foreground': 'oklch(0.984 0.003 247.858)',
  '--border': 'oklch(0.929 0.013 255.508)',
  '--input': 'oklch(0.929 0.013 255.508)',
  '--ring': 'oklch(0.704 0.04 256.788)',
  '--control-edge': 'oklch(0.62 0.03 257)',
  '--radius': '0.5rem',
  '--font-body': 'sans-serif',
  '--font-display': 'sans-serif',
} as const;
const WBS_DARK = {
  '--background': 'oklch(0.129 0.042 264.695)',
  '--foreground': 'oklch(0.984 0.003 247.858)',
  '--card': 'oklch(0.208 0.042 265.755)',
  '--card-foreground': 'oklch(0.984 0.003 247.858)',
  '--popover': 'oklch(0.208 0.042 265.755)',
  '--popover-foreground': 'oklch(0.984 0.003 247.858)',
  '--primary': 'oklch(0.929 0.013 255.508)',
  '--primary-foreground': 'oklch(0.208 0.042 265.755)',
  '--secondary': 'oklch(0.279 0.041 260.031)',
  '--secondary-foreground': 'oklch(0.984 0.003 247.858)',
  '--muted': 'oklch(0.279 0.041 260.031)',
  '--muted-foreground': 'oklch(0.704 0.04 256.788)',
  '--accent': 'oklch(0.279 0.041 260.031)',
  '--accent-foreground': 'oklch(0.984 0.003 247.858)',
  '--destructive': 'oklch(0.704 0.191 22.216)',
  '--destructive-foreground': 'oklch(0.984 0.003 247.858)',
  '--border': 'oklch(1 0 0 / 10%)',
  '--input': 'oklch(1 0 0 / 15%)',
  '--ring': 'oklch(0.551 0.027 264.364)',
  '--control-edge': 'oklch(0.58 0.03 257)',
} as const;

describe('the SaaS theme', () => {
  const light = readCustomProperties(theme, ':root');
  const dark = readCustomProperties(theme, '.dark');

  it('imports the vocabulary it assigns', () => {
    expect(theme).toContain("@import '../../ui-core-01/src/vocabulary.css';");
    expect(tokens.length).toBeGreaterThan(20);
  });

  it('assigns every vocabulary token in the light palette', () => {
    expect(tokens.filter((token) => !light.has(token))).toEqual([]);
  });

  it('re-points every colour token in the dark palette', () => {
    const colours = tokens.filter(
      (token) => !PALETTE_INDEPENDENT.includes(token as (typeof PALETTE_INDEPENDENT)[number]),
    );
    // Proof: deleting `--ring` from `.dark` made this read `["--ring"]` and fail (2026-10-21).
    expect(colours.filter((token) => !dark.has(token))).toEqual([]);
  });

  it('declares color-scheme beside each palette', () => {
    expect(theme).toMatch(/:root\s*\{\s*color-scheme:\s*light;/);
    expect(theme).toMatch(/\.dark\s*\{\s*color-scheme:\s*dark;/);
  });

  it('assigns the kit tokens once, in the light block', () => {
    expect(KIT_TOKENS.filter((token) => !light.has(token))).toEqual([]);
    expect(KIT_TOKENS.filter((token) => dark.has(token))).toEqual([]);
  });

  // Proof: changing the light card and dark accent colours passed all six earlier theme cases.
  it('preserves the reviewed WBS colour values in both palettes', () => {
    for (const [token, value] of Object.entries(WBS_LIGHT))
      expect(light.get(token), token).toBe(value);
    for (const [token, value] of Object.entries(WBS_DARK))
      expect(dark.get(token), token).toBe(value);
  });
});
