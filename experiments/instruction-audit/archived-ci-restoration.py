"""Assign source and historical-output dispositions to the CI restoration receipt spans."""
import argparse
import csv
from difflib import SequenceMatcher
from functools import cache
import gzip
from hashlib import sha256
import io
import json
from pathlib import Path
import re
import subprocess

AUDIT = Path(__file__).resolve().parent
ROOT = AUDIT.parents[1]
BASE = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1'
CHANGE = Path('openspec/changes/ci-remote-capacity')
ARCHIVE = CHANGE / 'evidence/source-restoration-ci-20261030'
JOURNAL = CHANGE / 'verify.md'
PROOF = '/tmp/puni-source-restoration-ci-20261030/proof-v1/'
SOURCE = '/home/df/.codex/worktrees/f7f1/puni-00/'
LEDGER = AUDIT / 'archived-ci-restoration-ranges.tsv'


@cache
def original(path):
    return subprocess.check_output(['git', 'show', f'{BASE}:{path}'], cwd=ROOT)


def read_bindings():
    manifest_path = ARCHIVE / 'manifest.json'
    manifest = json.loads(original(manifest_path))
    assert original(manifest_path) == (ROOT / manifest_path).read_bytes()
    entries = {row['originalPath']: row for row in manifest['entries']}
    assert len(entries) == len(manifest['entries']) == 165

    def archived(name):
        entry = entries[name]
        carrier = entry['carrier']
        assert re.fullmatch(r'\d{4}\.txt', carrier)
        path = ARCHIVE / carrier
        body = original(path)
        assert body == (ROOT / path).read_bytes()
        assert (len(body), sha256(body).hexdigest()) == (entry['bytes'], entry['testedSHA256'])
        return path, body

    return archived


def review():
    archived = read_bindings()
    recipe_path, recipe_bytes = archived(PROOF + 'recipes.json')
    audit_path, audit_bytes = archived('/tmp/puni-source-restoration-ci-seven-independent-actual-audit-20261030.md')
    recipes = json.loads(recipe_bytes)
    eligible = {}
    table = original(JOURNAL).decode().splitlines()
    current_journal = (ROOT / JOURNAL).read_text()
    start = next(i for i, line in enumerate(table) if line.startswith('| New dependency'))
    limits = [
        ('singleton membership', 'membership', 'MODEL versus expected RESTORATION'),
        ('required parent', 'required-parent', 'Dispatch ordering only'),
        ('required target', 'required-target', 'MODEL execution/child marker'),
        ('rest exclusion', 'rest-exclusion', 'RESTORATION actually present'),
        ('runtime mapping', 'runtime-mapping', 'No separately observed full-mode fault'),
        ('matrix', 'matrix', 'Parsed workflow metadata only'),
        ('Node condition', 'node-condition', 'Parsed metadata only'),
    ]
    journal_ranges = {
        start + 1: ('H', str(recipe_path), 'The table heading introduced the seven archived dependency cases.')
    }
    for index, (recipe, (label, identity, witness)) in enumerate(zip(recipes, limits, strict=True)):
        assert recipe['index'] == index and recipe['id'] == identity
        line = start + index + 3
        assert table[line - 1].split('|')[1].strip() == label
        assert witness in audit_bytes.decode()
        assert table[line - 1] not in current_journal
        journal_ranges[line] = (
            'H', str(audit_path), f'Archived actual review records the named {identity} outcome and its scope.'
        )
        test_path, test_bytes = archived(SOURCE + recipe['testfile'])
        source_lines = test_bytes.decode().split('\n')
        for phase in ('fault', 'restored'):
            stem = f'{index:02d}-{identity}-{phase}'
            receipt_path, receipt_bytes = archived(PROOF + stem + '.json')
            stderr_path, stderr_bytes = archived(PROOF + stem + '.stderr')
            receipt = json.loads(receipt_bytes)
            outcome = 'fail' if phase == 'fault' else 'pass'
            assert receipt['exit'] == int(phase == 'fault')
            assert receipt['signal'] is None and receipt['stdoutEOF'] and receipt['stderrEOF']
            assert sha256(stderr_bytes).hexdigest() == receipt['stderrSHA256']
            lines = stderr_bytes.decode().splitlines()
            expected = [(outcome, recipe['outcomeName'])]
            assert [m.groups() for line in lines if (m := re.fullmatch(r'\((pass|fail)\) (.+) \[[\d.]+m?s\]', line))] == expected
            allowed = {}
            for i, text in enumerate(lines, 1):
                if match := re.fullmatch(r'(\d+) \| (.*)', text):
                    number, excerpt = int(match[1]), match[2]
                    assert excerpt == source_lines[number - 1]
                    allowed[i] = ('R', str(test_path), 'The reported source frame exactly matches the pinned test listing.')
                elif (
                    text == recipe['testfile'] + ':' or
                    re.fullmatch(r'\((pass|fail)\) .+ \[[\d.]+m?s\]', text) or
                    re.fullmatch(r' +\d+ (?:pass|fail|filtered out|expect\(\) calls)', text) or
                    re.fullmatch(r'Ran 1 test across 1 file\. \[[\d.]+m?s\]', text)
                ):
                    allowed[i] = ('H', str(receipt_path), 'Recorded Bun case or summary bound by the original phase receipt.')
            eligible[str(stderr_path)] = allowed
    eligible[str(JOURNAL)] = journal_ranges
    workflow = '.github/workflows/ci.yml'
    captured_path, captured = archived(SOURCE + workflow)
    left = captured.splitlines(keepends=True)
    right = original(workflow).splitlines(keepends=True)
    workflow_lines = {}
    for i, j, length in SequenceMatcher(None, left, right, autojunk=False).get_matching_blocks():
        block = left[i:i + length]
        if sum(bool(line.strip()) for line in block) < 3 or sum(map(len, block)) < 120:
            continue
        assert block == right[j:j + length]
        for offset in range(length):
            workflow_lines[i + offset + 1] = (
                'R',
                f'{BASE}:{workflow}',
                f'Archived lines {i + 1}–{i + length} repeat baseline lines {j + 1}–{j + length} byte for byte.',
            )
    eligible[str(captured_path)] = workflow_lines

    with (AUDIT / 'files.tsv').open() as source:
        file_paths = {
            row['file_id']: row['path']
            for row in csv.DictReader(source, delimiter='\t')
            if row['snapshot'] == 'baseline' and row['path'] in eligible
        }
    output = io.StringIO()
    writer = csv.writer(output, delimiter='\t', lineterminator='\n')
    writer.writerow('file_id start_byte end_byte first_line last_line coverage owner reading class initial_class'.split())
    with gzip.open(AUDIT / 'claims.tsv.gz', 'rt') as source:
        for row in csv.DictReader(source, delimiter='\t'):
            if row['class'] != 'U' or row['file_id'] not in file_paths:
                continue
            path = file_paths[row['file_id']]
            allowed = eligible[path]
            first, last = int(row['start_line']), int(row['end_line'])
            matches = {allowed.get(line) for line in range(first, last + 1)}
            if None in matches or len(matches) != 1:
                continue
            kind, owner, reading = matches.pop()
            writer.writerow([
                row['file_id'], row['start_byte'], row['end_byte'], first, last,
                'qualified', owner, reading, kind, row['class'],
            ])
    return output.getvalue()


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Verification requires Python assertions')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    ledger = review()
    if args.write:
        LEDGER.write_text(ledger)
    elif LEDGER.read_text() != ledger:
        raise ValueError('CI-restoration claim ledger differs')
    print(f'{len(ledger.splitlines()) - 1} source, output and journal ranges verified.')
