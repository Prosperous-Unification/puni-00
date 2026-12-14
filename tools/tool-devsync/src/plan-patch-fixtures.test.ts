import { execFileSync, spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test } from 'bun:test';
import { fromMarkdown } from 'mdast-util-from-markdown';
import { toString } from 'mdast-util-to-string';
import { visit } from 'unist-util-visit';

const plans = resolve(import.meta.dir, '../../../docs/superpowers/plans');
const repository = resolve(plans, '../../..');

function reviewedCheckout(
  run: (fixture: {
    head: string;
    tree: string;
    report: string;
    gate: (args: string[], env?: NodeJS.ProcessEnv) => SpawnSyncReturns<string>;
  }) => void,
) {
  const scratch = mkdtempSync(join(tmpdir(), 'reviewed-checkout-'));
  try {
    const tree = join(scratch, 'tree');
    const report = join(scratch, 'receipts');
    mkdirSync(tree);
    mkdirSync(report);
    const git = (...args: string[]) => execFileSync('git', args, { cwd: tree, encoding: 'utf8' });
    git('init', '--quiet');
    writeFileSync(join(tree, '.gitignore'), 'node_modules/\n');
    writeFileSync(join(tree, 'tracked'), 'reviewed\n');
    git('add', '.');
    git('-c', 'user.name=Audit', '-c', 'user.email=audit@example.invalid', 'commit', '-qm', 'base');
    run({
      head: git('rev-parse', 'HEAD').trim(),
      tree,
      report,
      gate: (args, env) =>
        spawnSync('bash', [join(plans, 'checks/reviewed-checkout.sh'), ...args], {
          cwd: tree,
          env: { ...process.env, ...env, TMPDIR: report },
          encoding: 'utf8',
        }),
    });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

test('reviewed checkout checks an independent SHA and writes the original receipts', () => {
  reviewedCheckout(({ head, report, gate }) => {
    expect(gate([head]).status).toBe(0);
    expect(readFileSync(join(report, 'evidence/base.txt'), 'utf8')).toBe(`base=${head}\n`);
    expect(readFileSync(join(report, 'evidence/status-before.txt'), 'utf8')).toBe('');
    const wrong = gate(['0'.repeat(40)]);
    expect(wrong.status).toBe(1);
    expect(wrong.stderr).toContain('does not match reviewed commit');
    expect(gate([head.slice(0, 12)]).status).toBe(2);
  });
});

test('reviewed checkout preserves the actual dirty listing and refuses it', () => {
  reviewedCheckout(({ head, tree, report, gate }) => {
    writeFileSync(join(tree, 'tracked'), 'uncommitted\n');
    mkdirSync(join(tree, 'nested'));
    writeFileSync(join(tree, 'nested/new'), 'untracked\n');
    const dirty = gate([head]);
    expect(dirty.status).toBe(1);
    expect(dirty.stderr).toContain('checkout is dirty');
    expect(readFileSync(join(report, 'evidence/status-before.txt'), 'utf8')).toBe(
      ' M tracked\n?? nested/new\n',
    );
  });
});

test('reviewed checkout refuses a failed Git read even with an empty status file', () => {
  reviewedCheckout(({ head, report, gate }) => {
    const git = Bun.which('git');
    if (git === null) throw Error('git is required');
    writeFileSync(
      join(report, 'git'),
      '#!/bin/bash\nif [[ $1 == status ]]; then exit 68; fi\nexec "$REVIEWED_TEST_GIT" "$@"\n',
      { mode: 0o755 },
    );
    const unavailable = gate([head], {
      PATH: [report, process.env['PATH']].join(':'),
      REVIEWED_TEST_GIT: git,
    });
    expect(unavailable.status).toBe(68);
    expect(readFileSync(join(report, 'evidence/status-before.txt'), 'utf8')).toBe('');
  });
});

test('reviewed checkout records the installed fast-check version and refuses a mismatch', () => {
  reviewedCheckout(({ head, tree, report, gate }) => {
    const dependency = join(tree, 'node_modules/fast-check');
    const file = join(dependency, 'package.json');
    expect(gate([head, '4.9.0']).status).toBe(1);
    mkdirSync(dependency, { recursive: true });
    writeFileSync(file, '{"version":null}');
    const malformed = gate([head, '4.9.0']);
    expect(malformed.status).toBe(1);
    expect(malformed.stderr).toContain('invalid fast-check version');
    writeFileSync(file, '{"version":"4.8.0"}');
    const stale = gate([head, '4.9.0']);
    expect(stale.status).toBe(1);
    expect(stale.stderr).toContain('expected fast-check 4.9.0');
    expect(readFileSync(join(report, 'evidence/fast-check.txt'), 'utf8')).toBe(
      'fast-check=4.8.0\n',
    );
    writeFileSync(file, '{"version":"4.9.0"}');
    expect(gate([head, '4.9.0']).status).toBe(0);
    expect(readFileSync(join(report, 'evidence/fast-check.txt'), 'utf8')).toBe(
      'fast-check=4.9.0\n',
    );
  });
});

test('reviewed checkout replaces each historical gate under the original heading', () => {
  const folder = '2026-09-21-batch-6';
  const planChecks = join(plans, 'checks');
  const originalMarker = "reviewed=<the SHA named in this attempt's slice note>";
  const gateName = 'reviewed-checkout.sh';
  const locations = (source: string, marker: string) => {
    const matches: [string, string][] = [];
    let heading = '';
    visit(fromMarkdown(source), (node) => {
      if (node.type === 'heading') heading = toString(node);
      if (node.type === 'code' && node.lang === 'sh' && node.value.includes(marker))
        matches.push([heading, node.value]);
    });
    return matches;
  };
  reviewedCheckout(({ head, tree, report }) => {
    const dependency = join(tree, 'node_modules/fast-check');
    mkdirSync(dependency, { recursive: true });
    writeFileSync(join(dependency, 'package.json'), '{"version":"4.9.0"}');
    let gates = 0;
    let versioned = 0;
    for (const plan of readdirSync(join(plans, folder)).filter((name) =>
      /^050-7-.*\.md$/.test(name),
    )) {
      const path = `docs/superpowers/plans/${folder}/${plan}`;
      const before = execFileSync(
        'git',
        ['show', '646f8bdd175eeb6d70ae7931bf122c8c55404ec1:' + path],
        {
          cwd: repository,
          encoding: 'utf8',
        },
      );
      const original = locations(before, originalMarker);
      const current = readFileSync(join(repository, path), 'utf8');
      const recipes = original.map(([heading, body]) => {
        const requiresVersion = body.includes('test "$version" = 4.9.0');
        if (requiresVersion) versioned++;
        return {
          heading,
          original: body.replace(originalMarker, 'reviewed="$reviewed"'),
          helper:
            'bash "$plan_checks/reviewed-checkout.sh" "$reviewed"' +
            (requiresVersion ? ' 4.9.0' : ''),
        };
      });
      expect(locations(current, originalMarker)).toEqual([]);
      // Proof: removing 4.9.0 from the theme-model command failed the original-call comparison.
      expect(locations(current, gateName)).toEqual(
        recipes.map(({ heading, helper }) => [heading, helper]),
      );
      for (const recipe of recipes) {
        const invoke = (command: string, reportLabel: string) => {
          const destination = join(report, plan, reportLabel);
          const execution = spawnSync('bash', ['-ec', command], {
            cwd: tree,
            encoding: 'utf8',
            env: { ...process.env, plan_checks: planChecks, reviewed: head, TMPDIR: destination },
          });
          expect(execution.status, execution.stderr).toBe(0);
          const evidence = join(destination, 'evidence');
          return {
            stdout: execution.stdout,
            receipts: readdirSync(evidence)
              .sort()
              .map((name) => [name, readFileSync(join(evidence, name), 'utf8')]),
          };
        };
        expect(invoke(recipe.helper, 'helper')).toEqual(invoke(recipe.original, 'original'));
        gates++;
      }
    }
    expect(gates).toBe(10);
    expect(versioned).toBe(3);
  });
});

const patchCommand =
  /^git (?:-c diff\.suppressBlankEmpty=true )?diff --no-color --no-ext-diff --no-renames --abbrev=\d+ [0-9a-f]{40}\^! -- [\w./-]+(?: [\w./-]+)*$/;
const fixtureCommand =
  /^gzip -dc (docs\/superpowers\/plans\/2026-09-21-batch-6\/patches\/[a-z0-9-]+\.patch\.gz)$/;
const excerptCommand =
  /^bun (docs\/superpowers\/plans\/read-git-diff\.mjs) ([0-9a-f]{40}) ([\w./-]+) (\d+) (\d+:\d+)$/;

function appliedPatch(original: string): string {
  const headers = [
    ...original.matchAll(
      /^diff --git a\/([\w./-]+) b\/\1\nindex ([a-f0-9]{8})\.\.([a-f0-9]{8}) 100644$/gm,
    ),
  ];
  expect(headers.length).toBeGreaterThan(0);
  expect(headers.length).toBe(original.split(/^diff --git /m).length - 1);
  const scratch = mkdtempSync(join(tmpdir(), 'plan-patch-index-'));
  try {
    execFileSync('git', ['init', '--bare', '--quiet', scratch]);
    const options = {
      cwd: scratch,
      env: {
        ...process.env,
        GIT_DIR: scratch,
        GIT_INDEX_FILE: join(scratch, 'index'),
      },
    };
    for (const [, name, before] of headers) {
      // Proof: another alternate store made the nested docs target lose the plan-import and
      // authentication preimages when Git rejected its history chain as too deep.
      const preimage = execFileSync('git', ['cat-file', 'blob', before], { cwd: repository });
      const oid = execFileSync('git', ['hash-object', '-w', '--stdin'], {
        ...options,
        input: preimage,
      })
        .toString()
        .trim();
      execFileSync(
        'git',
        ['update-index', '--add', '--cacheinfo', '100644,' + oid + ',' + name],
        options,
      );
    }
    execFileSync('git', ['apply', '--cached', '--whitespace=nowarn', '-'], {
      ...options,
      input: original,
    });
    let verified = original;
    for (const [header, name, before, after] of headers) {
      const oid = execFileSync('git', ['rev-parse', ':' + name], options)
        .toString()
        .trim();
      verified = verified.replace(
        header,
        header.replace(before + '..' + after, before + '..' + oid.slice(0, after.length)),
      );
    }
    return verified;
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

function planPatches(source: string) {
  const patches: {
    heading: string;
    patch: string;
    source: 'inline' | 'git' | 'fixture' | 'git-excerpt';
  }[] = [];
  let heading = '';
  visit(fromMarkdown(source), (node) => {
    if (node.type === 'heading') heading = toString(node);
    if (node.type !== 'code') return;
    if (node.lang === 'diff') {
      patches.push({ heading, patch: node.value + '\n', source: 'inline' });
    } else if (node.lang === 'sh' && patchCommand.test(node.value)) {
      const patch = execFileSync('git', node.value.split(' ').slice(1), {
        cwd: repository,
        encoding: 'utf8',
      });
      patches.push({ heading, patch, source: 'git' });
    } else if (node.lang === 'sh' && fixtureCommand.test(node.value)) {
      const patch = execFileSync('gzip', ['-dc', node.value.split(' ')[2]], {
        cwd: repository,
        encoding: 'utf8',
      });
      patches.push({ heading, patch, source: 'fixture' });
    } else if (node.lang === 'sh' && excerptCommand.test(node.value)) {
      const patch = execFileSync(process.execPath, node.value.split(' ').slice(1), {
        cwd: repository,
        encoding: 'utf8',
      });
      patches.push({ heading, patch, source: 'git-excerpt' });
    }
  });
  return patches;
}

for (const [name, gitDiffs, fixtures] of [
  ['040-6-e2-realtime', 7, 0],
  ['040-6-e3-plan-import', 4, 1],
  ['040-6-e4-authentication', 2, 4],
  ['050-7-b-application-runtime-preferences', 5, 0],
  ['050-7-e-page-lifecycle', 9, 0],
] as const) {
  test(name + ' preserves the patch edits, order, headings and resulting blob IDs', () => {
    const path = 'docs/superpowers/plans/2026-09-21-batch-6/' + name + '.md';
    const original = execFileSync(
      'git',
      ['show', '646f8bdd175eeb6d70ae7931bf122c8c55404ec1:' + path],
      {
        cwd: repository,
        encoding: 'utf8',
      },
    );
    const expected = planPatches(original);
    const printed = planPatches(readFileSync(join(repository, path), 'utf8'));
    expect(printed.length).toBe(expected.length);
    expect(printed.filter(({ source }) => source === 'git').length).toBe(gitDiffs);
    expect(printed.filter(({ source }) => source === 'fixture').length).toBe(fixtures);
    for (const [i, { heading, patch, source }] of printed.entries()) {
      expect(heading).toBe(expected[i].heading);
      // Proof: the original Authentication patch applied but recorded four incorrect target blob IDs.
      // Selecting index.ts instead of compose.ts also returned a valid diff and failed this comparison.
      expect(patch).toBe(
        source === 'fixture' ? appliedPatch(expected[i].patch) : expected[i].patch,
      );
    }
  });
}

test('the withdrawal plan prints and applies its four original proposed patches', () => {
  const name = 'docs/superpowers/plans/2026-09-21-batch-6/050-7-d-withdrawal-and-page-lifecycle.md';
  const gitFile = (revision: string, path: string) =>
    execFileSync('git', ['cat-file', 'blob', revision + ':' + path], { cwd: repository });
  const original = planPatches(
    gitFile('646f8bdd175eeb6d70ae7931bf122c8c55404ec1', name).toString(),
  );
  const printed = planPatches(readFileSync(join(repository, name), 'utf8'));
  expect(original).toHaveLength(4);
  expect(printed).toHaveLength(4);
  // Proof: an altered fixture still applied to its original input and failed this byte comparison.
  for (const [index, patch] of printed.entries()) {
    expect(patch.source).toBe('fixture');
    expect(patch.heading).toBe(original[index].heading);
    expect(patch.patch).toBe(original[index].patch);
  }

  const paths = printed
    .flatMap(({ patch }) => [...patch.matchAll(/^--- a\/([\w./-]+)$/gm)].map((match) => match[1]))
    .sort();
  expect(new Set(paths).size).toBe(8);
  const landed = '8e6b6495f8de442fc957a3a1196bfacc833b46ca';
  const scratch = mkdtempSync(join(tmpdir(), 'withdrawal-plan-patch-'));
  try {
    for (const path of paths) {
      mkdirSync(join(scratch, path, '..'), { recursive: true });
      writeFileSync(join(scratch, path), gitFile(landed + '^', path));
    }
    for (const { patch } of printed) {
      execFileSync('git', ['apply', '--whitespace=nowarn', '-'], { cwd: scratch, input: patch });
    }
    const digest = createHash('sha256');
    let matched = 0;
    for (const path of paths) {
      const proposed = readFileSync(join(scratch, path));
      digest.update(path + '\0').update(createHash('sha256').update(proposed).digest());
      if (proposed.equals(gitFile(landed, path))) matched++;
    }
    // Proof: a comment added to an input file still let all patches apply and changed this digest.
    expect(digest.digest('hex')).toBe(
      'b39ff04e35ef4c0c4d0d09f9dc6a40e5d0a210355d84e450cda8722a814f4e15',
    );
    expect(matched).toBe(3);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test.each([
  ['040-6-d-wiki-registration', 4],
  ['040-6-e-bounded-replay-sweep', 6],
  ['050-7-c-application-context', 1],
] as const)('%s reconstructs the original excerpts in place', (name, excerpts) => {
  const path = 'docs/superpowers/plans/2026-09-21-batch-6/' + name + '.md';
  const before = execFileSync(
    'git',
    ['cat-file', 'blob', '646f8bdd175eeb6d70ae7931bf122c8c55404ec1:' + path],
    {
      cwd: repository,
      encoding: 'utf8',
    },
  );
  const original = planPatches(before);
  const printed = planPatches(readFileSync(join(repository, path), 'utf8'));
  expect(printed.filter(({ source }) => source === 'git-excerpt')).toHaveLength(excerpts);
  // Proof: the neighboring line range printed a valid diff excerpt and failed this byte comparison.
  expect(printed.map(({ heading, patch }) => [heading, patch])).toEqual(
    original.map(({ heading, patch }) => [heading, patch]),
  );
});

test('the Git diff reader refuses an excerpt outside the available lines', () => {
  const refusal = spawnSync(
    process.execPath,
    [
      'docs/superpowers/plans/read-git-diff.mjs',
      'bb51b6df76f565e2b7f032f6ad7f921a7db6d192',
      'libs/wbs/application/core/src/index.ts',
      '3',
      '7:999999',
    ],
    { cwd: repository, encoding: 'utf8' },
  );
  expect(refusal.status).toBe(1);
  expect(refusal.stdout).toBe('');
  expect(refusal.stderr).toContain('outside the Git diff');
});

test('the suite move restores all 43 original inputs on retry and rejects a substituted fault', () => {
  const folder = join(plans, '2026-09-25-batch-7');
  const packet = 'suite-directory-move.md';
  const archive = 'suite-directory-move-patches.tar.gz';
  const scratch = mkdtempSync(join(tmpdir(), 'suite-move-inputs-'));
  try {
    const source = readFileSync(join(folder, packet), 'utf8');
    const calls = [
      ...source.matchAll(/^ *bash [^\n]+ "\$packet" "\$(TMPDIR|work)" suite-inputs$/gm),
    ];
    expect(calls.map((call) => call[1])).toEqual(['TMPDIR', 'work']);
    const destination = join(scratch, 'extracted');
    mkdirSync(destination);
    const packetDir = join(scratch, '2026-09-25-batch-7');
    const readerDir = join(scratch, '2026-09-21-batch-6');
    mkdirSync(packetDir);
    mkdirSync(readerDir);
    const reader = 'read-frontend-plan-patches.sh';
    copyFileSync(join(plans, '2026-09-21-batch-6', reader), join(readerDir, reader));
    copyFileSync(join(folder, packet), join(packetDir, packet));
    copyFileSync(join(folder, archive), join(packetDir, archive));
    const extract = (call: RegExpMatchArray) =>
      spawnSync('bash', ['-ec', call[0]], {
        env: { ...process.env, packet: join(packetDir, packet), [call[1]]: destination },
        encoding: 'utf8',
      });
    for (const call of calls) {
      expect(extract(call).status).toBe(0);
      const identity = createHash('sha256');
      for (const group of ['faults', 'patches', 'scripts']) {
        for (const name of readdirSync(join(destination, group)).sort()) {
          const path = group + '/' + name;
          identity.update(path + '\0');
          identity.update(
            createHash('sha256')
              .update(readFileSync(join(destination, path)))
              .digest(),
          );
        }
      }
      expect(identity.digest('hex')).toBe(
        '315b2c760a73f00757eeb33e5268efe0ec5c4b4f5dab8b7f036a50aa4de3ee5b',
      );
      copyFileSync(join(destination, 'faults/n2.diff'), join(destination, 'faults/n1.diff'));
    }
    execFileSync('tar', ['-czf', join(packetDir, archive), 'faults', 'patches', 'scripts'], {
      cwd: destination,
    });
    const patch = join(destination, 'patches/01.diff');
    writeFileSync(patch, 'existing patch');
    const refused = extract(calls[0]);
    expect(refused.status).toBe(1);
    expect(refused.stderr + refused.stdout).toContain(archive);
    expect(readFileSync(patch, 'utf8')).toBe('existing patch');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test.each([
  {
    folder: '2026-09-25-batch-7',
    unpack: 'unpack-di-bag-patches.sh',
    archive: '140-3-di-bag-patches.tar.gz',
    stages: 7,
    faults: 169,
    files: ['mutations', 'patches'],
  },
  {
    folder: '2026-09-21-batch-6',
    unpack: 'unpack-project-api-ports.sh',
    archive: '050-7-h-project-api-ports-fixtures.tar.gz',
    stages: 9,
    faults: 13,
    files: ['markers-memo.ts', 'mutations', 'patches'],
  },
])(
  '$archive extracts its Git patches and refuses a modified archive',
  ({ folder, unpack, archive, stages, faults, files }) => {
    const fixture = join(plans, folder);
    const scratch = mkdtempSync(join(tmpdir(), 'plan-patches-'));
    try {
      execFileSync('bash', [join(fixture, unpack), scratch]);
      expect(readdirSync(scratch).sort()).toEqual([...files]);
      const implementation = readdirSync(join(scratch, 'patches')).sort();
      expect(implementation).toEqual(
        Array.from({ length: stages }, (_, index) => `0${String(index + 1)}.diff`),
      );
      const mutations = readdirSync(join(scratch, 'mutations'));
      expect(mutations).toHaveLength(faults);
      const patches = [
        ...implementation.map((name) => join(scratch, 'patches', name)),
        ...mutations.map((name) => join(scratch, 'mutations', name)),
      ];
      expect(
        execFileSync('git', ['apply', '--numstat', '--', ...patches], { cwd: scratch }).length,
      ).toBeGreaterThan(0);

      copyFileSync(join(fixture, unpack), join(scratch, unpack));
      copyFileSync(join(scratch, 'mutations/t1.diff'), join(scratch, 'mutations/t2.diff'));
      execFileSync('tar', ['-czf', archive, ...files], { cwd: scratch });
      const destination = join(scratch, 'rejected');
      mkdirSync(destination);
      const refusal = spawnSync('bash', [join(scratch, unpack), destination]);
      expect(refusal.status).toBe(1);
      expect(refusal.stdout.toString() + refusal.stderr.toString()).toContain(archive);
      expect(readdirSync(destination)).toEqual([]);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  },
);

test.each([
  { packet: '050-7-e2a-hmr-amendment', stages: 6, faults: 0 },
  { packet: '050-7-f1-theme-hook-model', stages: 17, faults: 0 },
  { packet: '050-7-j-project-runtime', stages: 9, faults: 23 },
  { packet: '050-7-k-log-out', stages: 6, faults: 13 },
  { packet: '050-7-l-isolated-checks-and-architecture', stages: 11, faults: 33 },
  { packet: '050-7-m-project-replacement', stages: 6, faults: 13 },
  { packet: '140-1-2-report-libraries-migration', stages: 5, faults: 13 },
  { packet: '050-7-f2-delivery-call-sites', stages: 22, faults: 33 },
  { packet: '050-7-g-project-prerequisites', stages: 17, faults: 43 },
  { packet: '050-7-i-session-runtime', stages: 9, faults: 24 },
])(
  '$packet can extract each group twice and rejects a substituted archive',
  ({ packet, stages, faults }) => {
    const fixture = join(plans, '2026-09-21-batch-6');
    const reader = join(fixture, 'read-frontend-plan-patches.sh');
    const scratch = mkdtempSync(join(tmpdir(), 'frontend-plan-patches-'));
    const name = packet + '.md';
    const archive = packet + '-patches.tar.gz';
    const original = join(
      packet.startsWith('140-') ? join(plans, '2026-09-25-batch-7') : fixture,
      name,
    );
    try {
      const extract = (group: string) => execFileSync('bash', [reader, original, scratch, group]);
      extract('patches');
      expect(readdirSync(scratch)).toEqual(['patches']);
      expect(readdirSync(join(scratch, 'patches'))).toHaveLength(stages);
      const first = join(scratch, 'patches/01.diff');
      const bytes = readFileSync(first);
      writeFileSync(join(scratch, 'patches/unrelated'), 'keep');
      extract('patches');
      expect(readFileSync(first)).toEqual(bytes);
      expect(readFileSync(join(scratch, 'patches/unrelated'), 'utf8')).toBe('keep');
      if (faults) {
        extract('mutations');
        const mutations = readdirSync(join(scratch, 'mutations')).sort();
        expect(mutations).toHaveLength(faults);
        const fault = join(scratch, 'mutations', mutations[0]);
        const payload = readFileSync(fault);
        extract('mutations');
        expect(readFileSync(fault)).toEqual(payload);
        expect(
          execFileSync('git', ['apply', '--numstat', fault], { cwd: scratch }).length,
        ).toBeGreaterThan(0);
      }
      expect(
        execFileSync('git', ['apply', '--numstat', first], { cwd: scratch }).length,
      ).toBeGreaterThan(0);
      writeFileSync(first, 'modified patch');
      execFileSync('tar', ['-czf', archive, 'patches'], { cwd: scratch });
      const destination = join(scratch, 'rejected');
      mkdirSync(destination);
      const refusal = spawnSync('bash', [reader, join(scratch, name), destination, 'patches']);
      expect(refusal.status).toBe(1);
      expect(refusal.stderr.toString() + refusal.stdout.toString()).toContain(archive);
      expect(readdirSync(destination)).toEqual([]);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  },
);

test('slice path reader unions codemod and patch paths, and refuses incomplete inputs', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'slice-paths-'));
  try {
    const folder = join(plans, '2026-09-25-batch-7');
    execFileSync('bash', [join(folder, 'unpack-di-bag-patches.sh'), scratch]);
    const paths = join(scratch, 'codemod-paths.txt');
    const patch = join(scratch, 'patches/02.diff');
    writeFileSync(paths, 'apps/wbs/first.ts\npackage.json\n');
    const expected = 'apps/wbs/first.ts\nbun.lock\npackage.json\n';
    const digest = createHash('sha256').update(expected).digest('hex');
    const read = (...patches: string[]) =>
      spawnSync(process.execPath, [join(folder, 'slice-paths.ts'), digest, paths, ...patches], {
        cwd: scratch,
        encoding: 'utf8',
      });
    const listed = read(patch);
    expect(listed.stderr).toBe('');
    expect(listed.status).toBe(0);
    expect(listed.stdout).toBe(expected);
    writeFileSync(paths, 'apps/wbs/wrong.ts\npackage.json\n');
    const wrong = read(patch);
    expect(wrong.status).toBe(1);
    expect(wrong.stderr).toContain('path set digest');
    expect(wrong.stdout).toBe('');
    const missing = read(join(scratch, 'absent.diff'), patch);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('absent.diff');
    expect(missing.stdout).toBe('');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test.each([
  [
    '040-6-e5-saved-plans',
    15,
    11,
    '84dec091c080302b352b51dd5930e564bf41f35e2de596e1804e6e351db8969f',
  ],
  [
    '040-6-e6-resource-modules',
    15,
    13,
    '00e904097d0436bf0aef84cb7477e5cb95a4e1f914689ea81092d0a5570132a0',
  ],
  [
    '040-6-e7-per-admission-resources',
    35,
    36,
    '885717a03a408774067432484bbcf71f0d2c9796b53ce8928c485c49b01ca2ed',
  ],
  ['040-6-e8-work-item', 12, 6, '6fe12f070ad8ffab01b4fcc840b71868e97eb3f13ee9f66e97fff4b320bf70b0'],
  [
    '040-6-g-plan-commands',
    16,
    9,
    '03d7147a372419d628dd7c8adf38d9e25df2da54be0271b352be7a58006494a8',
  ],
  [
    '040-6-h-optimization',
    18,
    15,
    'ffe38f7a523151e0682e2b4f0f36d228344bab234cffc08f426ed9819b3b9215',
  ],
  [
    '040-6-i-label-agreement',
    5,
    1,
    '886c987b7b06103a0bda3e26d60150af8ca86dab46b1f99614e2911eff8f07ea',
  ],
] as const)(
  'the %s rehearsal reads its original named inputs',
  (packet, patches, listings, digest) => {
    const folder = join(plans, '2026-09-21-batch-6');
    const source = join(folder, packet + '.md');
    const scratch = mkdtempSync(join(tmpdir(), 'composition-inputs-'));
    try {
      const report = execFileSync(
        'python3',
        [join(folder, 'read-composition-inputs.py'), source, scratch],
        { encoding: 'utf8' },
      );
      expect(report.trim()).toBe(`diffs=${String(patches)} listings=${String(listings)}`);
      const files = readdirSync(scratch).sort();
      const identity = createHash('sha256');
      for (const filename of files) {
        identity.update(filename + '\0');
        identity.update(
          createHash('sha256')
            .update(readFileSync(join(scratch, filename)))
            .digest(),
        );
      }
      expect(identity.digest('hex')).toBe(digest);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  },
);

test('a changed composition archive fails before replacing an existing input', () => {
  const folder = join(plans, '2026-09-21-batch-6');
  const scratch = mkdtempSync(join(tmpdir(), 'changed-composition-inputs-'));
  try {
    const reader = join(scratch, 'read-composition-inputs.py');
    copyFileSync(join(folder, 'read-composition-inputs.py'), reader);
    const archive = readFileSync(join(folder, 'composition-plan-inputs.zip'));
    writeFileSync(
      join(scratch, 'composition-plan-inputs.zip'),
      Buffer.concat([archive, Buffer.from('different')]),
    );
    const first = join(scratch, '01.patch');
    writeFileSync(first, 'existing input');
    const attempt = spawnSync(
      'python3',
      [reader, join(folder, '040-6-i-label-agreement.md'), scratch],
      { encoding: 'utf8' },
    );
    expect(attempt.status).toBe(1);
    expect(attempt.stderr).toContain('Composition fixture digest differs');
    expect(readFileSync(first, 'utf8')).toBe('existing input');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test.each([
  {
    kind: 'TypeScript',
    pattern: /^python3 (docs\/superpowers\/plans\/read-rehearsal\.py) ([\w.-]+\/[\w.-]+)$/gm,
    flags: [],
    digest: 'af9ef444d716fa5dc17d38ef2120f9a97c814def7e813a8599f13f1d0271b3b7',
  },
  {
    kind: 'document',
    pattern:
      /^python3 (docs\/superpowers\/plans\/read-rehearsal\.py) --document ([0-9a-f]{40}:[\w./-]+)$/gm,
    flags: ['--document'],
    digest: 'ff0a2a9134d36dbeb5beff13a62a530251430849bed796dbdece5538c83cd411',
  },
])('dated $kind listings print their original bytes', ({ pattern, flags, digest }) => {
  const root = resolve(plans, '../../..');
  const entries: string[] = [];
  for (const document of new Bun.Glob('**/*.md').scanSync({ cwd: plans })) {
    const source = readFileSync(join(plans, document), 'utf8');
    for (const command of source.matchAll(pattern)) {
      const output = execFileSync('python3', [command[1], ...flags, command[2]], { cwd: root });
      const contentHash = createHash('sha256').update(output).digest('hex');
      entries.push([document, command[2], contentHash].join('\t'));
    }
  }
  // Proof: one changed document in a valid archive failed the roster in a checkout without Git history.
  const roster = createHash('sha256')
    .update(entries.sort().join('\n') + '\n')
    .digest('hex');
  expect(roster).toBe(digest);
});

test('the documented browser rehearsal selects a free shift or refuses before launching', () => {
  const script = join(plans, 'checks/playwright-port-shift.sh');
  const planPath = 'docs/superpowers/plans/2026-09-21-batch-6/050-7-e-page-lifecycle.md';
  const plan = readFileSync(join(repository, planPath), 'utf8');
  const original = execFileSync(
    'git',
    ['show', '646f8bdd175eeb6d70ae7931bf122c8c55404ec1:' + planPath],
    {
      cwd: repository,
      encoding: 'utf8',
    },
  );
  const command = 'found=$(bash docs/superpowers/plans/checks/playwright-port-shift.sh)';
  const commands = (markdown: string) =>
    fromMarkdown(markdown).children.flatMap((node) =>
      node.type === 'code' &&
      node.value.includes('chromium-bfcache.status') &&
      node.value.includes('found=')
        ? [node.value]
        : [],
    );
  const originalCommands = commands(original);
  expect(originalCommands).toHaveLength(2);
  // Proof: changing the browser project in one migrated recipe failed the original-command comparison.
  expect(commands(plan)).toEqual(
    originalCommands.map((recipe) =>
      recipe.replace(
        /^shift=300\nfound=""\nwhile \[ "\$shift" -le 3000 \][\s\S]*?(?=^echo "using E2E_PORT_SHIFT)/m,
        command + '\n',
      ),
    ),
  );
  const bash = execFileSync('bash', ['-c', 'printf "%s\n" "$BASH"'], { encoding: 'utf8' }).trim();
  const scratch = mkdtempSync(join(tmpdir(), 'playwright-ports-'));
  const inspector = join(scratch, 'ss');
  const inspect = (contents: string) => {
    writeFileSync(inspector, `#!${bash}\n${contents}\n`, { mode: 0o755 });
    return spawnSync(bash, [script], { env: { ...process.env, PATH: scratch }, encoding: 'utf8' });
  };
  try {
    const available = inspect('printf "State Recv-Q Send-Q Local Peer\n"');
    expect(available.status).toBe(0);
    expect(available.stdout).toBe('300\n');

    for (const port of [3400, 3500, 4500]) {
      const conflict = inspect(`printf '%s\n' 'LISTEN 0 10 127.0.0.1:${String(port)} 0.0.0.0:*'`);
      expect(conflict.status).toBe(0);
      expect(conflict.stdout).toBe('600\n');
    }
    const long = inspect(
      "for ((n = 10000; n < 15000; n++)); do printf 'LISTEN 0 10 127.0.0.1:%s 0.0.0.0:*\n' \"$n\"; done\nprintf 'LISTEN 0 10 127.0.0.1:3400 0.0.0.0:*\n'",
    );
    expect(long.status).toBe(0);
    expect(long.stdout).toBe('600\n');

    const interrupted = inspect('printf "State Recv-Q Send-Q Local Peer\n"; exit 2');
    expect(interrupted.status).toBe(1);
    expect(interrupted.stdout).toBe('');
    expect(interrupted.stderr).toContain('ss failed to inspect listening ports (exit 2)');

    const exhausted = inspect(
      'for ((shift = 300; shift <= 3000; shift += 300)); do printf \'LISTEN 0 10 127.0.0.1:%s 0.0.0.0:*\n\' "$((3100 + shift))"; done',
    );
    expect(exhausted.status).toBe(1);
    expect(exhausted.stdout).toBe('');
    expect(exhausted.stderr).toContain('no free port shift found up to 3000');

    rmSync(inspector);
    const missing = spawnSync(bash, [script], {
      env: { ...process.env, PATH: scratch },
      encoding: 'utf8',
    });
    expect(missing.status).toBe(1);
    expect(missing.stdout).toBe('');
    expect(missing.stderr).toContain('ss failed to inspect listening ports (exit 127)');
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test('the documented OpenSpec recipes preserve historical validation and report output', () => {
  const batch = 'docs/superpowers/plans/2026-09-21-batch-6';
  const script = 'docs/superpowers/plans/checks/validate-openspec.sh';
  const historical =
    /^OPENSPEC_TELEMETRY=0 bunx @fission-ai\/openspec@1\.12\.0 validate --all --json \| tee "\$report"\njq -s -e '\n[\s\S]*?^' "\$report" >\/dev\/null$/gm;
  const invocation = `bash ${script} "$report"`;
  const inlineEvidence =
    /^report=\$\(mktemp "\$TMPDIR\/evidence\/openspec-([a-z0-9-]+)\.XXXXXX\.json"\)\nbash docs\/superpowers\/plans\/checks\/validate-openspec\.sh "\$report"(\njq -c '\.summary\.totals' "\$report")?(?![\s\S])/gm;
  const compact = (_source: string, label: string, totals: string | undefined) =>
    `bash ${script} --evidence ${label}${totals ? ' --totals' : ''}`;

  const recipes = (source: string, match: (command: string) => boolean) => {
    const commands: string[] = [];
    visit(fromMarkdown(source), (node) => {
      if (node.type === 'code' && node.lang === 'sh' && match(node.value)) {
        commands.push(node.value);
      }
    });
    return commands;
  };
  let checked = 0;
  for (const name of readdirSync(join(repository, batch)).filter((name) => name.endsWith('.md'))) {
    const path = join(batch, name);
    const current = readFileSync(join(repository, path), 'utf8');
    const original = execFileSync(
      'git',
      ['show', '646f8bdd175eeb6d70ae7931bf122c8c55404ec1:' + path],
      { cwd: repository, encoding: 'utf8' },
    );
    const originalRecipes = recipes(original, (command) => Boolean(command.match(historical)));
    const currentRecipes = recipes(current, (command) => command.includes('bash ' + script + ' '));
    // Proof: changing the recorded report name or totals field failed the command comparison.
    expect(currentRecipes, name).toEqual(
      originalRecipes.map((command) =>
        command.replace(historical, invocation).replace(inlineEvidence, compact),
      ),
    );
    checked += currentRecipes.length;
  }
  expect(checked).toBe(22);

  const inheritedPath = process.env['PATH'];
  if (!inheritedPath) throw new Error('The shell tool path is required');
  const scratch = mkdtempSync(join(tmpdir(), 'plan-openspec-'));
  try {
    writeFileSync(
      join(scratch, 'bunx'),
      '#!/bin/sh\n[ "$OPENSPEC_TELEMETRY" = 0 ] || exit 80\n[ "$*" = "@fission-ai/openspec@1.12.0 validate --all --json" ] || exit 81\nprintf "%s" "$REPORT"\nexit "$VALIDATOR_STATUS"\n',
      { mode: 0o755 },
    );
    const report = join(scratch, 'report with spaces.json');
    const green = '{"summary":{"totals":{"passed":1,"failed":0}}}\n';
    const invoke = (output: string, status: number, args = [report]) =>
      spawnSync('bash', [script, ...args], {
        cwd: repository,
        env: {
          ...process.env,
          PATH: scratch + ':' + inheritedPath,
          TMPDIR: scratch,
          OPENSPEC_TELEMETRY: '1',
          REPORT: output,
          VALIDATOR_STATUS: String(status),
        },
        encoding: 'utf8',
      });
    const valid = invoke(green, 0);
    expect(valid.status).toBe(0);
    expect(valid.stdout).toBe(green);
    expect(readFileSync(report, 'utf8')).toBe(green);
    // Proof: removing pipefail hid exit 17 behind tee and a passing report.
    expect(invoke(green, 17).status).toBe(17);
    expect(invoke(green, 0, [scratch]).status).not.toBe(0);
    const evidence = join(scratch, 'evidence');
    expect(invoke(green, 0, ['--evidence', '../escape']).status).toBe(2);
    expect(invoke(green, 0, ['--evidence', 'base', '--wrong']).status).toBe(2);
    const reported = invoke(green, 0, ['--evidence', 'base', '--totals']);
    expect(reported.status).toBe(0);
    expect(reported.stdout).toBe(green + '{"passed":1,"failed":0}\n');
    const failed = invoke(green, 17, ['--evidence', 'base', '--totals']);
    expect(failed.status).toBe(17);
    expect(failed.stdout).toBe(green);
    const raw = invoke(green, 0, ['--evidence', 'validation-baseline']);
    expect(raw.status).toBe(0);
    expect(raw.stdout).toBe(green);
    const reports = readdirSync(evidence);
    expect(
      reports.filter((name) => /^openspec-base\.[A-Za-z0-9]{6}\.json$/.test(name)),
    ).toHaveLength(2);
    expect(
      reports.filter((name) => /^openspec-validation-baseline\.[A-Za-z0-9]{6}\.json$/.test(name)),
    ).toHaveLength(1);
    for (const name of reports) expect(readFileSync(join(evidence, name), 'utf8')).toBe(green);
    for (const output of [
      '',
      '{',
      green + green,
      '{"summary":{"totals":{"passed":0,"failed":0}}}',
      '{"summary":{"totals":{"passed":2,"failed":1}}}',
      '{"summary":{"totals":{"passed":1,"failed":false}}}',
      '{"summary":{"totals":{"passed":1.5,"failed":0}}}',
    ]) {
      expect(invoke(output, 0).status).not.toBe(0);
      expect(readFileSync(report, 'utf8')).toBe(output);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

const checksByPacket = {
  vitest: [
    '050-7-f2-delivery-call-sites',
    '050-7-g-project-prerequisites',
    '050-7-h-project-api-ports',
    '050-7-i-session-runtime',
    '050-7-j-project-runtime',
  ],
  'vitest-errors': ['050-7-k-log-out', '050-7-m-project-replacement'],
  'vitest-nx': ['050-7-l-isolated-checks-and-architecture'],
  'bun-nx': ['140-1-2-report-libraries-migration', '140-3-di-bag-migration'],
  bun: ['suite-directory-move'],
};

for (const [profile, packets] of Object.entries(checksByPacket)) {
  test(`plan checks preserve the ${profile} summary and the child's exit status`, () => {
    const setup = [
      'cp docs/superpowers/plans/checks/{run-check,expect-status}.sh "$TMPDIR/"',
      `printf '%s\\n' ${profile} > "$TMPDIR/check-summary"`,
    ].join('\n');
    for (const packet of packets) {
      const batch = packet.startsWith('050-') ? '2026-09-21-batch-6' : '2026-09-25-batch-7';
      expect(readFileSync(join(plans, batch, packet + '.md'), 'utf8')).toContain(setup);
    }
    const scratch = mkdtempSync(join(tmpdir(), 'plan-check-'));
    const invoke = (command: string[]) =>
      spawnSync('bash', command, {
        cwd: resolve(plans, '../../..'),
        env: { ...process.env, TMPDIR: scratch },
        encoding: 'utf8',
      });
    try {
      expect(invoke(['-ec', setup]).status).toBe(0);
      const capture = join(scratch, 'run-check.sh');
      const verify = join(scratch, 'expect-status.sh');
      const sample = 'status=0\nErrors  2\nTest Files 2 failed\n  2 pass\nRan 3 tests\n';
      const command = [
        capture,
        'probe',
        'bash',
        '-c',
        'printf "%s" "$1"; exit 7',
        'child',
        sample + 'interrupted',
      ];
      expect(invoke(command).status).not.toBe(0);
      mkdirSync(join(scratch, 'evidence'));
      expect(invoke([verify, 'probe', '7']).status).not.toBe(0);
      const captured = invoke(command);
      expect(captured.status).toBe(0);
      const expectedSummary: Record<string, string> = {
        vitest: 'status=0 Test Files 2 failed status=7',
        'vitest-errors': 'status=0 Errors  2 Test Files 2 failed status=7',
        'vitest-nx': 'status=0 Test Files 2 failed   2 pass status=7',
        'bun-nx': 'status=0 Test Files 2 failed   2 pass status=7',
        bun: 'status=0  2 pass Ran 3 tests status=7',
      };
      expect(captured.stdout).toBe(`probe | ${expectedSummary[profile]}\n`);
      // Proof: all eleven former recorders joined an unterminated child message to the status line.
      expect(readFileSync(join(scratch, 'evidence/probe.log'), 'utf8')).toBe(
        sample + 'interrupted\nstatus=7\n',
      );
      expect(invoke([verify, 'probe', '7']).status).toBe(0);
      expect(invoke([verify, 'probe', '0']).status).not.toBe(0);
      expect(invoke([capture, 'probe', 'true']).status).toBe(0);
      expect(invoke([verify, 'probe', '0']).status).toBe(0);
      expect(readFileSync(join(scratch, 'evidence/probe.log'), 'utf8')).toBe('status=0\n');
      writeFileSync(join(scratch, 'check-summary'), 'unknown\n');
      expect(invoke([capture, 'probe', 'true']).status).toBe(2);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
}

test('the plan filters select one passing test per complete fault record', () => {
  execFileSync('python3', [join(import.meta.dir, 'plan-proof-filters.test.py')], {
    stdio: 'pipe',
  });
}, 30_000);

test('shared Vitest replay records both outcomes and restores before accepting or stopping', () => {
  for (const scenario of ['red-green', 'false-green', 'multi-file']) {
    reviewedCheckout(({ tree, report }) => {
      mkdirSync(join(tree, 'apps/wbs/fe-01'), { recursive: true });
      mkdirSync(join(report, 'evidence'));
      mkdirSync(join(report, 'mutations'));
      writeFileSync(join(report, 'check-summary'), 'vitest\n');
      writeFileSync(join(report, 'proofs.txt'), 'first\ntracked\nsuite.test.ts\nexact title\n');
      const patch =
        'diff --git a/tracked b/tracked\n--- a/tracked\n+++ b/tracked\n@@ -1 +1 @@\n-reviewed\n+injected\n';
      const second =
        'diff --git a/.gitignore b/.gitignore\n--- a/.gitignore\n+++ b/.gitignore\n@@ -1 +1 @@\n-node_modules/\n+other/\n';
      writeFileSync(
        join(report, 'mutations/first.diff'),
        scenario === 'multi-file' ? patch + second : patch,
      );
      writeFileSync(
        join(report, 'bunx'),
        [
          '#!/usr/bin/env bash',
          '[[ "$*" == "vitest run suite.test.ts -t exact title" && "$TZ" == UTC ]] || exit 9',
          'read -r value < ../../../tracked',
          'printf "   Tests %s\\n" "$value"',
          scenario === 'red-green' ? '[[ "$value" == reviewed ]]' : 'exit 0',
          '',
        ].join('\n'),
        { mode: 0o755 },
      );
      const result = spawnSync('bash', [join(plans, 'checks/replay-vitest-faults.sh')], {
        cwd: tree,
        env: { ...process.env, PATH: report + ':' + (process.env.PATH ?? ''), TMPDIR: report },
        encoding: 'utf8',
      });
      expect(result.status).toBe(scenario === 'red-green' ? 0 : 1);
      expect(readFileSync(join(tree, 'tracked'), 'utf8')).toBe('reviewed\n');
      expect(readFileSync(join(tree, '.gitignore'), 'utf8')).toBe('node_modules/\n');
      if (scenario === 'multi-file') {
        expect(result.stderr).toContain('expected a content-only patch');
        expect(readdirSync(join(report, 'evidence'))).toEqual([]);
      } else if (scenario === 'false-green') {
        expect(result.stderr).toContain('injected test did not exit 1');
        expect(readdirSync(join(report, 'evidence')).sort()).toEqual(['first.log', 'first.patch']);
      } else {
        expect(result.stdout).toBe('first |    Tests injected\n');
        expect(readFileSync(join(report, 'evidence/first.log'), 'utf8')).toBe(
          '   Tests injected\nstatus=1\n',
        );
        expect(readFileSync(join(report, 'evidence/first.green.log'), 'utf8')).toBe(
          '   Tests reviewed\nstatus=0\n',
        );
      }
    });
  }
});
const sharedVitestProofPackets = [
  '050-7-g-project-prerequisites',
  '050-7-h-project-api-ports',
  '050-7-i-session-runtime',
  '050-7-j-project-runtime',
];

test('four Batch 6 plans use the shared red and green proof runner', () => {
  for (const packet of sharedVitestProofPackets) {
    const source = readFileSync(join(plans, '2026-09-21-batch-6', packet + '.md'), 'utf8');
    expect(source).toContain('bash docs/superpowers/plans/checks/replay-vitest-faults.sh');
  }
});
