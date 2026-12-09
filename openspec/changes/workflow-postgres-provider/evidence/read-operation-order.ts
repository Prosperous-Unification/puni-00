import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

interface Location {
  path: string;
  startLine: number;
  endLine: number;
}

interface Operation {
  method: string;
  mode: 'read' | 'write';
  port: Location & { port: string; method: string; signature: string };
  implementation: Location;
  orderedStages: { stage: number; name: string; detail: string; citations: Location[] }[];
  helpers: (Location & { symbol: string })[];
  primarySuites: (Location & { symbol: string })[];
  focusedTests: (Location & {
    titleExpression: string;
    directMethodCalls: (Location & { method: string })[];
  })[];
  notes: string[];
}

const [selection, ...extra] = process.argv.slice(2);
if (!selection || extra.length) throw new Error('Expected --list or one method name.');

const compressed = readFileSync(new URL('./postgres-operation-order.json.gz', import.meta.url));
// Proof: a valid replacement gzip with reversed transaction stages fails the digest test.
if (
  createHash('sha256').update(compressed).digest('hex') !==
  '7e68ffb20bb5d1db2ba9e7f7eb9beb24156980a08d55be04c1066809456f6270'
) {
  throw new Error('Published operation packet digest mismatch.');
}
// The digest above identifies the exact archived JSON with this schema.
const packet: { source: { commit: string }; rows: Operation[] } = JSON.parse(
  gunzipSync(compressed).toString('utf8'),
);
if (selection === '--list') {
  console.log(packet.rows.map((operation) => operation.method).join('\n'));
} else {
  const operation = packet.rows.find(({ method }) => method === selection);
  if (!operation) throw new Error('Unknown operation: ' + selection);
  const { path, startLine, endLine } = operation.implementation;
  console.log(
    JSON.stringify(
      {
        source: packet.source.commit,
        method: operation.method,
        mode: operation.mode,
        port: operation.port,
        implementation: { path, startLine, endLine },
        stages: operation.orderedStages,
        helpers: operation.helpers,
        suites: operation.primarySuites,
        tests: operation.focusedTests,
        notes: operation.notes,
      },
      null,
      2,
    ),
  );
}
