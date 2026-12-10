"""Replay the three archived projection checks and their CI replacement on altered reports."""

import ast
from copy import deepcopy
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
PACKET = Path('openspec/changes/wbs-burokrat-evaluation/evidence')
TEST = Path('tools/tool-devsync/src/wbs-survey-evidence.test.ts')


def faults(projection, verdict):
    for fault in ['allow', 'drop', 'duplicate', 'foreign', 'wrong-rule-status']:
        changed = deepcopy(projection)
        findings = changed['projectedFindings']
        if fault == 'allow':
            changed['allowed'] = True
        elif fault == 'drop':
            findings.pop()
        elif fault == 'duplicate':
            findings[0] = findings[1]
        elif fault == 'foreign':
            findings[0] = next(row for row in verdict['findings']
                               if not any(row['path'].startswith(p) for p in changed['prefixes']))
        else:
            changed['globalRuleInventory'][0]['status'] = 'evaluated-clean'
        yield fault, changed


def replay(scratch):
    source = ROOT / PACKET
    target = scratch / TEST
    target.parent.mkdir(parents=True)
    shutil.copyfile(ROOT / TEST, target)
    (scratch / 'node_modules').symlink_to((ROOT / 'node_modules').resolve(), target_is_directory=True)
    for original in sorted(source.glob('candidate-*')):
        # The previous checker also hashed a host-specific runtime. Only its projection loop
        # answers the question about changed report bytes.
        checker = ast.parse((original / 'check-evidence.py.txt').read_text())
        loops = [n for n in checker.body if isinstance(n, ast.For) and
                 isinstance(n.target, ast.Name) and n.target.id == 'wbs']
        if len(loops) != 1:
            raise ValueError(f'Ambiguous historical check in {original.name}')
        loop = compile(ast.Module(body=loops, type_ignores=[]), str(original), 'exec')
        folder = scratch / PACKET / original.name
        shutil.copytree(original, folder)
        identity = json.loads((folder / 'identity.json').read_bytes())
        verdict = json.loads((folder / 'full.stdout.txt').read_bytes())
        target_projection = folder / 'wbs-090.json'
        accepted = target_projection.read_bytes()
        command = ['bun', 'test', str(TEST), '-t', identity['candidateSha'][:8]]
        for fault, changed in faults(json.loads(accepted), verdict):
            target_projection.write_text(json.dumps(changed))
            exec(loop, dict(folder=folder, json=json, identity=identity, sha=identity['candidateSha'],
                            verdict=verdict))
            run = subprocess.run(command, cwd=scratch, capture_output=True)
            if run.returncode != 1 or b'1 fail' not in run.stderr or b'Expected' not in run.stderr:
                raise RuntimeError(f'{original.name}: {fault}: {run.stderr.decode()[-600:]}')
            print(original.name, fault, 'accepted by original loop, rejected by CI')
        target_projection.write_bytes(accepted)
        run = subprocess.run(command, cwd=scratch, check=True, capture_output=True)
        if b'1 pass' not in run.stderr:
            raise RuntimeError(f'Restored {original.name} was not exercised')
    archive = scratch / 'openspec/changes/archive/2026-10-17-wbs-burokrat-evaluation'
    archive.parent.mkdir()
    (scratch / PACKET).parent.rename(archive)
    subprocess.run(['bun', 'test', str(TEST)], cwd=scratch, check=True)


if __name__ == '__main__':
    with tempfile.TemporaryDirectory(prefix='survey-replay-') as temp:
        replay(Path(temp))
