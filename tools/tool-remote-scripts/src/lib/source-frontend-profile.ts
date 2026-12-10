import type { SourceEntry, SourceStartupManifest } from './source-startup-manifest';

export type SourceFrontendProfile = 'wbs-source-frontend-wire-v1';
// These fourteen fixed inputs and one complete configuration pair select a response profile, not the complete producer closure.
const INPUTS = {
  'apps/wbs/fe-01/index.html': {
    bytes: 2482,
    sha256: '12a941b6fbccfe6530b333b9e9c59bd77d6246001e72f90f76ce3fdfbdd62ae7',
  },
  'apps/wbs/fe-01/src/main.tsx': {
    bytes: 527,
    sha256: '9da12f96ac12958e268241fe0c8c6cdd6cbcb0f56db569830af1ced291a7200e',
  },
  'deploy/dev-src/Dockerfile': {
    bytes: 1721,
    sha256: '431666ddc8762b08feaa201642c95df6d4b7de983d002b09d32e360161167fcc',
  },
  'deploy/dev-src/compose.yml': {
    bytes: 3762,
    sha256: '7c8d1168a38f89c4bf3390c12664d769d8d5f447041b7125ec4e99be4366b5b1',
  },
  'node_modules/vite/package.json': {
    bytes: 5093,
    sha256: '4e41dd20c7a12e7e70915b235c0bf5b5158ec6709c1390804128af0867d6d6d9',
  },
  'node_modules/vite/dist/node/chunks/node.js': {
    bytes: 1354063,
    sha256: 'f64038f08022030b77efee87b6baa81933a7b77d820aaa64bc3262fda44d80b0',
  },
  'node_modules/vite/dist/node/index.js': {
    bytes: 2670,
    sha256: 'c7ea52906f843318d7971209ce62bd24bab60590275e8f415c5564fa35cb82dc',
  },
  'node_modules/@vitejs/plugin-react/package.json': {
    bytes: 2246,
    sha256: 'c5420bbbe5ea17fec4b09d44114f9eedd774efbfcc6f9a1d6228103b590af705',
  },
  'node_modules/@vitejs/plugin-react/dist/index.js': {
    bytes: 9466,
    sha256: '843c8567286d06945301c9c5568cad44b1a2f74cd00969152cbd210c2ff07117',
  },
  'node_modules/@tailwindcss/vite/package.json': {
    bytes: 992,
    sha256: 'cba2bb8613106ca608bbd757998b2cf56a464584e3848310338fe3fe3b4761aa',
  },
  'node_modules/@tailwindcss/vite/dist/index.mjs': {
    bytes: 8351,
    sha256: 'f80662823db60a7d2060ae37bedb98ab3a5039a32f9ab88a2a0c9c39e79f4d28',
  },
  'node_modules/react/package.json': {
    bytes: 1242,
    sha256: 'e40c3ed9b633c9ecf188e09a4be309780a1ea0a9c068278a30ff6a27e7b2dbb6',
  },
  'node_modules/react-dom/package.json': {
    bytes: 3057,
    sha256: '7c82f0967114d4b5d38b1f07e543af87c9919e8d3243f9604004819319cb2200',
  },
  'node_modules/rolldown/package.json': {
    bytes: 6127,
    sha256: '4a001feffe9d32b5fb63860d4faa8725f8a4d7a13c2c37b92587234ab3d66c23',
  },
};

// Both selected files must belong to one complete member; recognized off-diagonals refuse.
const CONFIGURATIONS = [
  {
    'apps/wbs/fe-01/vite.config.ts': {
      bytes: 19302,
      sha256: '0cd1af512952d71c83929cbff1e6ead7e8c2a80edd69ce66bfeb619df189de1b',
    },
    'apps/wbs/fe-01/project.json': {
      bytes: 8117,
      sha256: '9b28a0981a67d3d8397d60bf0eacfea15ce0d5043dceba8097e63f3cff74cc7e',
    },
  },
  {
    'apps/wbs/fe-01/vite.config.ts': {
      bytes: 19552,
      sha256: 'd45d95dea5a91f92a8aa02312241fe435f6445c265888ae9d79c304382da47e6',
    },
    'apps/wbs/fe-01/project.json': {
      bytes: 8132,
      sha256: 'a7525fa8215a2f49d9f5242a5e08bdeedd7b83d4cd9c3a2e61fa85a4a30aa762',
    },
  },
  {
    'apps/wbs/fe-01/vite.config.ts': {
      bytes: 19302,
      sha256: '0cd1af512952d71c83929cbff1e6ead7e8c2a80edd69ce66bfeb619df189de1b',
    },
    'apps/wbs/fe-01/project.json': {
      bytes: 8218,
      sha256: '5caf0f4894d2c16e8adb287e7fadb4adc6098d315d2abea5135a626baba8f11c',
    },
    // Proof: removing the epoch gate made the four serial-lint selector negatives admitted older complete package/lock epochs.
    onlyEpoch: 'registry-s3-20261108',
  },
];

const PAIRS = [
  {
    epoch: 'before-ctt',
    'package.json': {
      bytes: 4885,
      sha256: 'bf45a6e5f8f806d2762dfb22af77375a9ad55d806781a34812812de31f07eb74',
    },
    'bun.lock': {
      bytes: 533044,
      sha256: 'bf54a6c6202a5d8f54f9bb8fe7e76935a8f4c667c660da720db3fd5f16391383',
    },
  },
  {
    epoch: 'ctt-0.12.0',
    'package.json': {
      bytes: 4930,
      sha256: '74ba36c471df0f1dd7ca4221a49f1dd9bab2c7feb7d022a5ff6be39a3aff0e8a',
    },
    'bun.lock': {
      bytes: 533521,
      sha256: 'e3e915704bce2282142eae1f2374cd6217f408d1fed38ae116579a4f6fb1025d',
    },
  },
  {
    epoch: 'fresh-main-20261104',
    'package.json': {
      bytes: 4992,
      sha256: '6482624ce19f7d9ea6cd919328f839e3bb7bb8c48ae120a4f5c3104e9a87c381',
    },
    'bun.lock': {
      bytes: 534113,
      sha256: '129512f0a0fc719b814e7998353190f8827d96085f99000c418c6988ebbbb728',
    },
  },
  // Proof: removing this fourth pair made the actual canonical-fixture selector consumer refuse; the same selected HTTP test passed after exact restoration (2026-11-05).
  {
    epoch: 'fresh-main-20261105-ctt-0.13.0',
    'package.json': {
      bytes: 4992,
      sha256: '0b635ebde6513e9bce36d000bbd04fc3cc817ff49074af8e5e3219910a97f131',
    },
    'bun.lock': {
      bytes: 534113,
      sha256: '48b5cea4e2ac740d300f4e41cc705dfb5213210c4db378f8cdf65640fb695adb',
    },
  },
  // Proof: omitting only this fifth member refused the genuine canonical selector positive;
  // this proves valid-input entry necessity, not invalid-input admission.
  {
    epoch: 'registry-s3-20261108',
    'package.json': {
      bytes: 5030,
      sha256: '275ef2c4c16de5cb045cbd9ef5d73b334b549a31be8b1d665eeab2c227e05caf',
    },
    'bun.lock': {
      bytes: 543082,
      sha256: '983e79b374f112b2be6971188d9ad3e8cdfec29f50c0340fa23b62dafc28c9c6',
    },
  },
];

function refuse(): never {
  throw new Error('source frontend input profile unsupported');
}

function readFrontendInput(
  namespace: ReadonlyMap<string, SourceEntry>,
  path: string,
): SourceEntry | undefined {
  let pending = path.split('/');
  const resolved: string[] = [];
  let links = 0;
  while (pending.length > 0) {
    const [segment, ...remaining] = pending;
    pending = remaining;
    if (segment === '..') {
      // Proof: root-escape omission accepted traversal above the shared namespace; its direct selector negative failed, then passed after restoration.
      if (resolved.length === 0) refuse();
      resolved.pop();
      continue;
    }
    const prefix = [...resolved, segment].join('/');
    const child = namespace.get(prefix);
    if (child?.kind === 'symlink') {
      // Proof: ceiling omission admitted a forty-first declared link; the selector refusal failed, then passed after restoration.
      if (++links > 40) refuse();
      // Proof: substituting the still-present good target admitted a valid changed-target original capture; its refusal failed, then passed after restoration.
      pending.unshift(...child.target.split('/'));
      continue;
    }
    const root = prefix === 'node_modules' || prefix === '.git';
    // Proof: ancestor-gate omission independently admitted missing/file ancestors before '..'; both selector negatives failed, then passed after restoration.
    if (!root && (child === undefined || (pending.length > 0 && child.kind !== 'directory')))
      refuse();
    resolved.push(segment);
  }
  return namespace.get(resolved.join('/'));
}

/** Selects fourteen fixed size/hash inputs, one of eleven exact Vite, project, package and lock combinations from the original already decoded canonical manifest. Private lookup follows declared relative links in its source/dependencies/git namespace, including real ancestors before '..', with the same forty-link ceiling. No live filesystem, response, version fallback or caller digest supplies expectations; this literal grants no readiness or startup authority. */
export function selectSourceFrontendProfile(
  manifest: SourceStartupManifest,
): SourceFrontendProfile {
  const namespace = new Map<string, SourceEntry>();
  for (const entry of manifest.entries) {
    const name =
      entry.root === 'source'
        ? entry.path
        : entry.root === 'dependencies'
          ? `node_modules/${entry.path}`
          : `.git/${entry.path}`;
    // Proof: namespace-gate omission admitted duplicate and synthetic-root ambiguity; both selector negatives failed, then passed after restoration.
    if (name === 'node_modules' || name === '.git' || namespace.has(name)) refuse();
    namespace.set(name, entry);
  }
  for (const [path, expected] of Object.entries(INPUTS)) {
    const entry = readFrontendInput(namespace, path);
    // Proof: tuple-gate omission admitted an independently captured changed index; original capture's refusal failed, then passed after restoration.
    if (entry?.kind !== 'file' || entry.size !== expected.bytes || entry.sha256 !== expected.sha256)
      refuse();
  }
  const matches = (path: string, expected: { bytes: number; sha256: string }) => {
    const entry = readFrontendInput(namespace, path);
    return (
      entry?.kind === 'file' && entry.size === expected.bytes && entry.sha256 === expected.sha256
    );
  };
  // Proof: accepting the November 4 package with the November 5 lock failed the frontend manifest pair test.
  if (
    !PAIRS.some(
      (pair) =>
        matches('package.json', pair['package.json']) &&
        matches('bun.lock', pair['bun.lock']) &&
        CONFIGURATIONS.some(
          (configuration) =>
            (!('onlyEpoch' in configuration) || configuration.onlyEpoch === pair.epoch) &&
            matches(
              'apps/wbs/fe-01/vite.config.ts',
              configuration['apps/wbs/fe-01/vite.config.ts'],
            ) &&
            matches('apps/wbs/fe-01/project.json', configuration['apps/wbs/fe-01/project.json']),
        ),
    )
  )
    refuse();
  return 'wbs-source-frontend-wire-v1';
}
