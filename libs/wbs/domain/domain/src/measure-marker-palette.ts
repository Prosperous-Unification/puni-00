import {
  contrastRatio,
  MARKER_BACKDROPS,
  PALETTE,
  parseHex,
  relativeLuminance,
} from './marker-color';

const backdrops = MARKER_BACKDROPS.map(({ name, color }) => ({
  name,
  rgb: parseHex(color),
}));

const palette = PALETTE.map(({ name, fill, label }) => {
  const rgb = parseHex(fill);
  const ratios = Object.fromEntries(
    backdrops.map((backdrop) => [backdrop.name, contrastRatio(rgb, backdrop.rgb)]),
  );
  const minimum = Math.min(...Object.values(ratios));
  const inkRatio = contrastRatio(rgb, parseHex(label));
  return { name, fill, label, luminance: relativeLuminance(rgb), minimum, inkRatio, ratios };
});

console.log(JSON.stringify({ backdrops: MARKER_BACKDROPS, palette }, null, 2));
