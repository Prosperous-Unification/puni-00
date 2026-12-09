import { type } from 'arktype';

const text = type(/\S/);
const options = type({
  worker: text,
  interface: text,
  example: text,
  hides: text,
  dependencies: text,
  tradeoffs: text,
})
  .array()
  .atLeastLength(3);

const args = process.argv.slice(2);
if (args.length === 1 && args[0] === '--schema') {
  process.stdout.write(JSON.stringify(options.toJsonSchema(), null, 2) + '\n');
} else {
  if (args.length !== 0)
    throw Error('Usage: design-options.ts [--schema]; reads proposals from stdin');
  const proposals = options.assert(JSON.parse(await Bun.stdin.text()));
  // Proof: repeated submitters and copied interface sketches each failed a CLI regression.
  for (const field of ['worker', 'interface'] as const) {
    const unique = new Set(proposals.map((proposal) => proposal[field].trim()));
    if (unique.size !== proposals.length) throw Error('Repeated design option ' + field);
  }
  process.stdout.write(String(proposals.length) + ' design options verified\n');
}
