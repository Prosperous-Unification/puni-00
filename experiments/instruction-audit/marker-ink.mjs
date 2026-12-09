import assert from 'node:assert/strict';
import console from 'node:console';
import { labelInk } from '../../libs/wbs/domain/domain/src/marker-color.ts';

const linear = Array.from({ length: 256 }, (_, channel) => {
  const srgb = channel / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
});
const crossover = Math.sqrt(0.0525) - 0.05;
const inkCounts = { '#000000': 0, '#ffffff': 0 };
let lower = { luminance: -Infinity };
let upper = { luminance: Infinity };
let minimum = { contrast: Infinity };

for (let red = 0; red < 256; red++) {
  for (let green = 0; green < 256; green++) {
    for (let blue = 0; blue < 256; blue++) {
      const luminance = 0.2126 * linear[red] + 0.7152 * linear[green] + 0.0722 * linear[blue];
      const black = (luminance + 0.05) / 0.05;
      const white = 1.05 / (luminance + 0.05);
      const fill = '#' + ((red << 16) | (green << 8) | blue).toString(16).padStart(6, '0');
      const ink = labelInk(fill);
      assert.equal(ink, black >= white ? '#000000' : '#ffffff', fill);
      inkCounts[ink]++;
      const contrast = Math.max(black, white);
      if (contrast < minimum.contrast) minimum = { fill, ink, contrast };
      if (luminance < crossover && luminance > lower.luminance) lower = { fill, luminance, ink };
      if (luminance > crossover && luminance < upper.luminance) upper = { fill, luminance, ink };
    }
  }
}
assert.ok(minimum.contrast >= 4.5);
assert.ok(crossover - lower.luminance < 1e-6 && upper.luminance - crossover < 1e-6);
console.log(
  JSON.stringify({ fills: 256 ** 3, inkCounts, crossover, lower, upper, minimum }, null, 2),
);
