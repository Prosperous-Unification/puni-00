import { resolve } from 'node:path';

import { JobCataloguePath, parseJobCatalogue } from '../contracts/job-catalogue';

if (import.meta.main) {
  const path = resolve(import.meta.dir, '../../../../../..', JobCataloguePath);
  const catalogue = parseJobCatalogue(await Bun.file(path).json());
  const gate = catalogue.jobs.find(({ id }) => id === 'gate');
  // Proof: the live target fails after removing the gate-tree reservation from the input.
  if (
    gate?.entrypoint !== 'bin/h2puni-gate.sh' ||
    gate.argumentProfile !== '<sha>' ||
    gate.enforcement !== 'observe' ||
    gate.provenance.kind !== 'calibrated' ||
    !gate.envelope.exclusive.includes('gate_tree')
  )
    throw new Error('Host-job catalogue must define an exclusive measured gate in observe mode');
  console.log('Host-job catalogue smoke passed');
}
