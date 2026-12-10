import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { cp, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const repo = resolve(import.meta.dir, '../..');
const revisions = [
  '9f682a350957363a59562c9f50d82d74841aff0e',
  '4d0de208a46db4dc5501420117e4e00fa827d038',
  'b1c9f7c287e062dabef1267275af7cfaeebec27c',
  '930d621f425652e27f01f07e0b1c387fd85b3e94',
  'e6f89639ad4d8df48b5792abc246f5471b4a3af0',
];
function blob(revision, path) {
  return execFileSync('git', ['show', revision + ':' + path], { cwd: repo });
}

const pairs = revisions.map((revision) => ({
  pkg: blob(revision, 'package.json'),
  lock: blob(revision, 'bun.lock'),
}));
const scratch = await mkdtemp(join(tmpdir(), 'frontend-epoch-matrix-'));
try {
  const owner = 'tools/tool-remote-scripts/src';
  await cp(join(repo, owner), join(scratch, owner), { recursive: true });
  await symlink(join(repo, 'node_modules'), join(scratch, 'node_modules'), 'dir');
  for (const path of [
    'apps/wbs/fe-01/index.html',
    'apps/wbs/fe-01/src/main.tsx',
    'apps/wbs/fe-01/vite.config.ts',
    'apps/wbs/fe-01/project.json',
    'deploy/dev-src/Dockerfile',
    'deploy/dev-src/compose.yml',
  ]) {
    await mkdir(dirname(join(scratch, path)), { recursive: true });
    await writeFile(join(scratch, path), blob(revisions[4], path));
  }
  const fixture = join(scratch, owner, 'fixtures');
  const { prepareSourceFrontendProfile } = await import(
    pathToFileURL(join(fixture, 'source-frontend-profile.ts')).href
  );
  const { withSourceFrontendProducer } = await import(
    pathToFileURL(join(fixture, 'source-frontend-producer.ts')).href
  );
  for (const pkg of pairs) {
    for (const lock of pairs) {
      await writeFile(join(scratch, 'package.json'), pkg.pkg);
      await writeFile(join(scratch, 'bun.lock'), lock.lock);
      const destination = await mkdtemp(join(scratch, 'copy-'));
      if (pkg === lock) {
        await prepareSourceFrontendProfile(destination);
        assert.deepEqual(await readFile(join(destination, 'package.json')), pkg.pkg);
        assert.deepEqual(await readFile(join(destination, 'bun.lock')), lock.lock);
      } else {
        await assert.rejects(prepareSourceFrontendProfile(destination), {
          message: 'frontend fixture inputs unsupported',
        });
        assert.deepEqual(await readdir(destination), []);
        await assert.rejects(
          withSourceFrontendProducer(() =>
            assert.fail('mixed epoch reached the response consumer'),
          ),
          { message: 'unsupported source frontend producer inputs' },
        );
      }
    }
  }
  console.log(
    '5 matching package/lock pairs copied byte for byte. Both owners refused all 20 mixed pairs.',
  );
} finally {
  await rm(scratch, { recursive: true, force: true });
}
