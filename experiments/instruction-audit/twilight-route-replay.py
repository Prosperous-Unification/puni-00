"""Verify the typed Twilight route map and unchanged native apply tasks against the baseline."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
BASE = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1'
CHANGE = Path('openspec/changes/twilight-control-plane')
TASKS = CHANGE / 'tasks.md'


def expanded(text):
    numbers = []
    for piece in text.split(','):
        start, *end = piece.strip().split('–')
        start_number = int(start.split('.')[0])
        if end:
            end_number = int(end[0].split('.')[0])
            assert end_number >= start_number
            numbers.extend(range(start_number, end_number + 1))
        else:
            numbers.append(start_number)
    return list(dict.fromkeys(numbers))


def route_comparison(original):
    historical = {}
    section = original.decode().split('User requirement to delivery location:\n', 1)[1]
    for line in section.splitlines():
        if not line.startswith('| TS-'):
            continue
        key, route = [cell.strip() for cell in line.strip('|').split('|')]
        ids = [f'TS-{n:02d}' for n in expanded(key.split(':', 1)[0].replace('TS-', ''))]
        tasks = [
            task
            for match in re.finditer(r'\bTasks? ([0-9.,– ]+)', route)
            for task in expanded(match[1].strip())
        ]
        for key in ids:
            assert key not in historical
            historical[key] = tasks

    data = json.loads((ROOT / CHANGE / 'requirement-routes.json').read_bytes())
    actual = {}
    notes = []
    slices = []
    for group in data['routes']:
        tasks = []
        for location in group['locations']:
            if isinstance(location, int):
                tasks.append(location)
            elif 'task' in location:
                tasks.append(location['task'])
                if 'note' in location:
                    notes.append((group['requirements'], location['task'], location['note']))
                if 'slices' in location:
                    slices.append((group['requirements'], location['task'], location['slices']))
        for key in group['requirements']:
            assert key not in actual
            actual[key] = tasks
    assert actual == historical and len(actual) == 37
    assert notes == [(['TS-28'], 9, 'planning contention')]
    assert 'Task 9 for planning contention' in section
    assert slices == [
        (['TS-32', 'TS-33', 'TS-34', 'TS-35'], 13, ['13.2', '13.3a', '13.3b', '13.3c', '13.3d', '13.4'])
    ]
    assert 'Tasks 13.2–13.4' in section


def native_apply(original):
    cli = ROOT / 'node_modules/@fission-ai/openspec/bin/openspec.js'
    with tempfile.TemporaryDirectory(prefix='twilight-route-native-') as temp:
        checkout = Path(temp)
        shutil.copytree(ROOT / CHANGE, checkout / CHANGE)
        shutil.copytree(ROOT / 'openspec/schemas', checkout / 'openspec/schemas')
        shutil.copyfile(ROOT / 'openspec/config.yaml', checkout / 'openspec/config.yaml')
        env = {**os.environ, 'OPENSPEC_TELEMETRY': '0'}
        def apply():
            output = subprocess.check_output(
                ['bun', str(cli), 'instructions', 'apply', '--change', CHANGE.name, '--json'],
                cwd=checkout, env=env,
            )
            return json.loads(output)
        current = apply()
        (checkout / TASKS).write_bytes(original)
        baseline = apply()
        assert current == baseline, 'The native apply response changed'
        assert len(current['tasks']) == 51
        assert current['progress'] == {'total': 51, 'complete': 0, 'remaining': 51}
    return current['progress']


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Verification requires Python assertions')
    original = subprocess.check_output(['git', 'show', f'{BASE}:{TASKS}'], cwd=ROOT)
    route_comparison(original)
    print(json.dumps({'requirementRoutes': 37, 'nativeApplyProgress': native_apply(original)}))
