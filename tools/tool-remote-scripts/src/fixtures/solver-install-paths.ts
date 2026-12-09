const controllerHome = '/home/puni1/';
const controllerState = controllerHome + 'wbs/state';
const controllerSocket = '/run/user/1000/wbs-solver/supervisor.sock';

/** Remap logical controller paths without rewriting physically owned fixture paths. */
export function mapSolverInstallPaths(script: string, root: string, state?: string): string {
  const anchors = new Map([
    [root + '/', root + '/'],
    ...(state === undefined ? [] : [[controllerState, state] as const]),
    [controllerHome, root + '/home/'],
    [controllerSocket, root + '/ready.sock'],
  ]);
  const pattern = new RegExp(
    [...anchors.keys()].map((path) => path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'),
    'g',
  );
  return script.replace(pattern, (path) => {
    const fixturePath = anchors.get(path);
    if (fixturePath === undefined) throw new Error('Unexpected solver fixture path match');
    return fixturePath;
  });
}

if (import.meta.main) {
  const [root, state] = process.argv.slice(2);
  if (!root) throw new Error('Solver fixture requires its owned scratch path');
  process.stdout.write(mapSolverInstallPaths(await Bun.stdin.text(), root, state));
}
