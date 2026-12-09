import postcss from 'postcss';

/** The stylesheet with every block comment removed. */
export function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/**
 * Returns the last declaration of each custom property directly inside matching
 * top-level blocks, such as `:root`, `.dark` or `@theme inline`.
 *
 * @throws When no block opens with `selector`, because a test asserting on an
 * empty map would pass against a file that lost the block.
 */
export function readCustomProperties(css: string, selector: string): ReadonlyMap<string, string> {
  const properties = new Map<string, string>();
  let found = false;
  // Proof: the kit’s six theme tests passed when the entire theme was restricted to print.
  for (const block of postcss.parse(css).nodes) {
    if (block.type !== 'rule' && block.type !== 'atrule') continue;
    const header =
      block.type === 'rule' ? block.selector : `@${block.name} ${block.params}`.trimEnd();
    if (header !== selector || !block.nodes) continue;
    found = true;
    for (const declaration of block.nodes) {
      if (declaration.type !== 'decl' || !declaration.prop.startsWith('--')) continue;
      const priority = declaration.important ? ' !important' : '';
      properties.set(declaration.prop, declaration.value + priority);
    }
  }
  if (!found) throw new Error(`no block opens with ${selector}`);
  return properties;
}

/**
 * The custom properties the vocabulary's `@theme inline` block references
 * through `var()`, deduplicated in first-seen order: the names a kit's theme
 * must assign in every palette.
 */
export function vocabularyTokens(vocabularyCss: string): readonly string[] {
  const names: string[] = [];
  for (const value of readCustomProperties(vocabularyCss, '@theme inline').values()) {
    for (const [, name] of value.matchAll(/var\((--[a-z0-9-]+)\)/g)) {
      if (!names.includes(name)) names.push(name);
    }
  }
  return names;
}
