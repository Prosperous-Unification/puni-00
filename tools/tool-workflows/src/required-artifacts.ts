import { readFileSync, writeFileSync } from 'node:fs';

import { type } from 'arktype';

const artifactId = type(/\S/);
const artifact = type({
  id: artifactId,
  requires: artifactId.array(),
  status: "'done' | 'skipped' | 'ready' | 'blocked'",
  'missingDeps?': artifactId.array(),
});
const nativeStatus = type({ applyRequires: artifactId.array(), artifacts: artifact.array() });

/** Follow every required edge, including prerequisites of an already-written artifact. */
function planArtifacts(input: unknown) {
  const { artifacts, ...workflow } = nativeStatus.assert(input);
  const byId = new Map(artifacts.map((entry) => [entry.id, entry]));
  if (byId.size !== artifacts.length) throw new Error('Duplicate artifact identifier');
  const active = new Set<string>();
  const visited = new Set<string>();
  const ordered: typeof artifacts = [];
  function visit(id: string): void {
    if (visited.has(id)) return;
    const entry = byId.get(id);
    if (!entry) throw new Error(`Unknown artifact: ${id}`);
    if (active.has(id)) throw new Error(`Cyclic artifact dependency at ${id}`);
    active.add(id);
    // Proof: skipping the edges of done tasks lost the missing design in the native graph-hole test.
    entry.requires.forEach(visit);
    active.delete(id);
    visited.add(id);
    ordered.push(entry);
  }
  workflow.applyRequires.forEach(visit);
  const requiredArtifacts = ordered.slice();
  // Refuse an invalid graph even when the broken node falls outside this change's work.
  for (const id of byId.keys()) visit(id);
  const satisfied = new Set(
    ordered.filter(({ status }) => status === 'done' || status === 'skipped').map(({ id }) => id),
  );
  for (const { id, status, requires, missingDeps } of ordered) {
    if (satisfied.has(id)) continue;
    const missing = requires.filter((dependency) => !satisfied.has(dependency));
    if (
      (status === 'blocked') !== missing.length > 0 ||
      (missingDeps &&
        (missing.length !== missingDeps.length ||
          missing.some((dependency) => !missingDeps.includes(dependency))))
    ) {
      throw new Error(`Blocked dependencies disagree for artifact ${id}`);
    }
  }
  const pendingArtifacts = requiredArtifacts.map(({ id }) => id).filter((id) => !satisfied.has(id));
  return { ...workflow, requiredArtifacts, pendingArtifacts };
}

try {
  const input: unknown = JSON.parse(readFileSync(0, 'utf8'));
  writeFileSync(1, JSON.stringify(planArtifacts(input)) + '\n');
} catch (error) {
  writeFileSync(
    2,
    `Invalid OpenSpec artifact graph: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
