import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

import { readOutsideReferences } from '../../../tools/tool-devsync/src/outside-path-literals';
import { readDepthSensitiveConfigPaths } from '../../../tools/tool-devsync/workspace-inventory.mjs';
import { readProjects } from '../../../tools/tool-devsync/workspace-projects.mjs';

const [section, directory] = process.argv.slice(2);
if (!directory) throw new Error('Expected the extracted configuration and test directory.');
const workspace = pathToFileURL(resolve(directory) + sep);
if (section === 'configs') {
  const entries = await readDepthSensitiveConfigPaths(workspace);
  for (const { file, propertyPath, value } of entries) {
    console.log([file, propertyPath, value].join('\t'));
  }
} else if (section === 'reads') {
  for (const project of await readProjects(workspace)) {
    const references = await readOutsideReferences(workspace, project.root);
    for (const { reader, target } of references)
      console.log([project.name, reader, target].join('\t'));
  }
} else {
  throw new Error('Expected configs or reads.');
}
