"""Check original span and assertion references, run production cases, or replay isolated faults."""

import argparse
import collections
import csv
import gzip
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


AUDIT = Path(__file__).resolve().parent
ROOT = AUDIT.parents[1]
DOMAIN = 'libs/wbs/domain/domain/src/'
SERVICE = 'libs/wbs/application/core/src/service/'
API = 'apps/wbs/be-01/src/controller/'
SQLITE = API + 'connected-command-admission.controller.db.test.ts'
PLAN = SERVICE + 'connected-plan.test.ts'
SOLVER = 'libs/wbs/domain/contracts/solver/src/'
ORIGINAL = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1'
BOUNDS = {'12603': (3, 76), '12610': (42, 65)}


def verify():
    def load(name):
        opener = gzip.open if name.endswith('.gz') else open
        with opener(AUDIT / name, 'rt') as stream:
            yield from csv.DictReader(stream, delimiter='\t')

    def key(row):
        return row['file_id'], row['start_byte'], row['end_byte']

    original = {}
    for row in load('claims.tsv.gz'):
        bounds = BOUNDS.get(row['file_id'])
        if bounds and bounds[0] <= int(row['start_line']) <= bounds[1]:
            original[key(row)] = row
    owners = {}
    for row in load('connected-graph-owners.tsv'):
        assert row['owner'] not in owners
        owners[row['owner']] = row
        body = (ROOT / row['test_path']).read_text().splitlines()
        for number in map(int, row['observation_lines'].split(',')):
            line = body[number - 1]
            assert any(s in line for s in ('expect(', 'self.assert', ').to', '].to')), (row['owner'], number, line)
        production, number = row['production_path_line'].rsplit(':', 1)
        assert (ROOT / production).read_text().splitlines()[int(number) - 1].strip()
    sources = {row['file_id']: subprocess.check_output(
        ['git', 'show', ORIGINAL + ':' + row['path']], cwd=ROOT
    ) for row in load('files.tsv') if row['file_id'] in BOUNDS}
    counts = collections.Counter()
    for row in load('connected-graph-ranges.tsv.gz'):
        prior = original.pop(key(row))
        assert (prior['start_line'], prior['class']) == (row['start_line'], row['initial_class'])
        span = sources[row['file_id']][int(row['start_byte']):int(row['end_byte'])]
        heading = span.startswith((b'### Requirement:', b'#### Scenario:'))
        assert heading == (row['decision'] == 'structure')
        if not heading:
            assert row['owners'] and set(row['owners'].split(',')).issubset(owners)
        counts[row['decision']] += 1
    assert not original
    print(dict(counts))


def run_cases(bun):
    solver_tests = 'libs/wbs/adapters/solver-py/tests'
    groups = [
        [DOMAIN + f + '.test.ts' for f in ('connected-step-node', 'schedule-connected', 'without-held-subtrees')],
        [SERVICE + f + '.test.ts' for f in ('connected-dependency-graph', 'connected-plan', 'connected-readiness')],
        ['-t', 'mounted external authoring stays dormant|step interleaving|distinct tasks interleave|expand all four pairs|connected typed-(add|update) refuses', SQLITE],
        ['-t', 'restricted readable predecessor|conceals facts|successor owner|rechecks old external predecessor', API + 'cross-project-dependency-commands.controller.db.test.ts'],
        [SOLVER + f + '.test.ts' for f in ('connected-boundaries', 'typed-dependency-solver')],
    ]
    for args in groups:
        subprocess.run([bun, 'test', '--timeout=60000', *args], cwd=ROOT, check=True)
    subprocess.run([sys.executable, '-c', "from importlib.metadata import version; assert version('ortools') == '9.15.6755'"], check=True)
    subprocess.run([sys.executable, '-m', 'unittest', 'discover', '-s', solver_tests, '-p', 'test_connected.py'], cwd=ROOT, check=True)


def run_faults(bun):
    faults = [
        ('libs/wbs/application/core/src/module/work-item/work-item.resource.ts', 'private async typedRefusal(',
         "return cycle === null ? null : cycle.kind === 'self_node' ? 'self_node' : 'cycle';", 'return null;',
         SQLITE, 'admitted distinct tasks interleave', ('"ok": true', '"reason": "cycle"')),
        (SERVICE + 'schedule-parts.ts', 'const unreducedInput:', 'input: withoutHeldSubtrees(unreducedInput, heldLeafIds)',
         'input: unreducedInput', PLAN, 'sole five-day external', ('Expected: 0', 'Received: 5')),
    ]
    with tempfile.TemporaryDirectory(prefix='connected-graph-control-') as directory:
        clone = Path(directory) / 'tree'
        subprocess.run(['git', 'clone', '--shared', '--quiet', str(ROOT), str(clone)], check=True)
        (clone / 'node_modules').symlink_to((ROOT / 'node_modules').resolve(), target_is_directory=True)
        shutil.copyfile(ROOT / PLAN, clone / PLAN)
        for path, marker, healthy, fault, test, name, evidence in faults:
            source = clone / path
            body = source.read_text()
            assert body == (ROOT / path).read_text()
            offset = body.index(healthy, body.index(marker))
            args = [bun, 'test', '--timeout=60000', '-t', name, test]
            clean = subprocess.run(args, cwd=clone, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            assert clean.returncode == 0 and '1 pass' in clean.stdout, clean.stdout
            source.write_text(body[:offset] + fault + body[offset + len(healthy):])
            broken = subprocess.run(args, cwd=clone, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
            assert broken.returncode == 1 and '1 fail' in broken.stdout and all(value in broken.stdout for value in evidence), broken.stdout
            source.write_text(body)
            print(name, 'passed healthy and failed at the expected assertion')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation', choices=['verify', 'cases', 'faults'])
    args = parser.parse_args()
    if args.operation == 'verify':
        verify()
    else:
        bun = shutil.which('bun')
        if not bun or subprocess.check_output([bun, '--version'], text=True).strip() != '1.4.4':
            raise SystemExit('Put Bun 1.4.4 on PATH.')
        os.environ['PYTHONDONTWRITEBYTECODE'] = '1'
        (run_cases if args.operation == 'cases' else run_faults)(bun)
