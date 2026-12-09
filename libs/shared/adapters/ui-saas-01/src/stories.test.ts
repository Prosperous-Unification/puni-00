import { access } from 'node:fs/promises';

import { composeStories } from '@storybook/react-vite';
import { describe, expect, it } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import * as buttonStories from './button.stories';
import { listPrimitives, toFileStem } from './exports.testing';
import { BUTTON_SIZES, BUTTON_VARIANTS, buttonVariants } from './index';

const cards = composeStories(buttonStories);

function renderButtons(card: typeof cards.Default) {
  const buttons: { classes: Set<string>; pressed: string | null; disabled: boolean }[] = [];
  new HTMLRewriter()
    .on('button', {
      element(button) {
        buttons.push({
          classes: new Set(button.getAttribute('class')?.split(/\s+/)),
          pressed: button.getAttribute('aria-pressed'),
          disabled: button.hasAttribute('disabled'),
        });
      },
    })
    .transform(renderToStaticMarkup(createElement(card)));
  return buttons;
}

/** Whether a file beside this one exists; any failure other than absence is rethrown. */
async function isPresent(name: string): Promise<boolean> {
  try {
    await access(new URL(`./${name}`, import.meta.url));
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return false;
    throw error;
  }
}

describe('the kit catalogue', () => {
  it('has a story file for every exported primitive', async () => {
    const primitives = listPrimitives();
    expect(primitives.length).toBeGreaterThan(0);
    const missing: string[] = [];
    for (const { name } of primitives) {
      if (!(await isPresent(`${toFileStem(name)}.stories.tsx`))) missing.push(name);
    }
    // Proof: moving `label.stories.tsx` away made this read `["Label"]` and fail (2026-10-21).
    expect(missing).toEqual([]);
  });

  it('renders each button variant and size in an individual story', () => {
    const individual = Object.values(cards).filter((card) => {
      const buttons = renderButtons(card);
      const { variant, size } = card.args;
      const expected = buttonVariants({ variant, size }).split(' ');
      return buttons.length === 1 && expected.every((token) => buttons[0].classes.has(token));
    });
    // Proof: a 'ghost' comment kept the old check green when Ghost rendered outline. The missing variant now fails by name.
    expect(
      BUTTON_VARIANTS.filter((key) => !individual.some((card) => card.args.variant === key)),
    ).toEqual([]);
    expect(
      BUTTON_SIZES.filter((key) => !individual.some((card) => card.args.size === key)),
    ).toEqual([]);
  });

  it('renders both toggle states and a disabled control in their stories', () => {
    const toggles = renderButtons(cards.Pressed).map((button) => button.pressed);
    expect(toggles).toContain('false');
    expect(toggles).toContain('true');
    // Proof: the original story suite passed when Disabled rendered an enabled button. The rendered-state check failed.
    expect(renderButtons(cards.Disabled).some((button) => button.disabled)).toBe(true);
  });
});
