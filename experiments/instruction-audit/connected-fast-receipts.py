"""Check the original rows replaced by connected Fast receipt links."""
import argparse
import csv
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
FOLDER = Path('openspec/changes/cross-project-dependencies/evidence')
RECEIPTS = FOLDER / 'task-6-fast-proofs'
LEDGER = AUDIT / 'connected-fast-receipt-ranges.tsv'
TABLE = re.compile(r'^\| (.*?)\s+\| (.*?)\s+\|$')
CASE = re.compile(r'^\(fail\) connected detached Fast placement > (.*?) \[[\d.]+m?s\]$')


@cache
def original(path, revision=BASE):
    return subprocess.check_output(['git', 'show', f'{revision}:{path}'], cwd=ROOT)


def receipt(name):
    path = RECEIPTS / name
    raw = original(path)
    assert raw == (ROOT / path).read_bytes(), path
    return raw.decode()


def read_original_rows(path):
    current = (ROOT / path).read_text()
    for i, line in enumerate(original(path).decode().splitlines(), 1):
        match = TABLE.fullmatch(line)
        if match and line not in current:
            left, right = match.groups()
            yield i, left.strip(), right.strip()


def review():
    prior = FOLDER / 'task-6-fast.md'
    correction = FOLDER / 'task-6-fast-round1.md'
    roster_name = 'puni-connected-fast-mutations.json'
    cases = {}
    for item in json.loads(receipt(roster_name)):
        name = f'connected-fast-proof-{item["fault"]}.log'
        log = receipt(name)
        main, recap = re.split(r'^\d+ tests? failed:\n', log, maxsplit=1, flags=re.M)
        observed = [line for line in main.splitlines() if CASE.fullmatch(line)]
        assert observed and len(set(observed)) == len(observed)
        assert observed == [line for line in recap.splitlines() if CASE.fullmatch(line)]
        assert observed * 2 == item['failures'] and item['exit'] == 1
        cases[item['fault']] = ('; '.join(CASE.fullmatch(line)[1] for line in observed), name)
    assert len(cases) == 21

    anchors = {
        prior: {
            'puni-connected-fast-calendar-manifest.json': '3a58f3d730031993b9d0cb15d97780362c266a9a',
        },
        correction: {
            'puni-connected-fast-calendar-round1-manifest.json': '734d5191d1cee4353227dba1da6d926fe72b9bb5',
        },
    }
    summary_sources = {
        prior: {
            '45 pass, 0 fail, 118 assertions': ('connected-fast-focused.log', ['45 pass', '0 fail', '118 expect() calls']),
            '1195 pass, 0 fail, 4307 assertions': ('connected-fast-core.log', ['1195 pass', '0 fail', '4307 expect() calls', '0/1 hit (0%)']),
            '151 pass, 0 fail, 15510 assertions': ('connected-fast-domain.log', ['151 pass', '0 fail', '15510 expect() calls']),
            '134 pass, 0 fail, 2874 assertions': ('connected-fast-calendar-regressions.log', ['134 pass', '0 fail', '2874 expect() calls']),
            'module target and core typecheck both pass, 0/2 cache hits': (
                'connected-fast-nx-typecheck-final.log', ['Successfully ran target typecheck', '0/2 hit (0%)']
            ),
        },
        correction: {
            '220 pass, 0 fail, 1093 assertions': (
                'puni-connected-fast-calendar-round1-live-saved.log', ['220 pass', '0 fail', '1093 expect() calls']
            ),
        },
    }
    focused = receipt('connected-fast-focused.log')
    sections = list(re.finditer(r'^\S.*\.test\.ts:$', focused, re.M))
    assert [
        len(re.findall(r'^\(pass\) ', focused[item.end():sections[i + 1].start() if i + 1 < len(sections) else len(focused)], re.M))
        for i, item in enumerate(sections)
    ] == [27, 18]
    readings = {}
    for path, manifests in anchors.items():
        source_rows = {}
        for name, revision in manifests.items():
            for source, digest in json.loads(receipt(name)).items():
                if source.startswith('/'):
                    continue
                assert sha256(original(source, revision)).hexdigest() == digest
                source_rows[source] = (digest, revision, name)
        entries = {}
        readings[str(path)] = entries
        seen_faults = set()
        seen_sources = set()
        for line, left, right in read_original_rows(path):
            if path == prior and left in cases:
                expected, name = cases[left]
                assert right == expected
                seen_faults.add(left)
                entries[line] = (str(RECEIPTS / name), f'Original run and roster agree on the named {left} failures.')
            elif left.strip('`') in source_rows:
                source = left.strip('`')
                expected, revision, name = source_rows[source]
                assert right.strip('`') == expected
                seen_sources.add(source)
                entries[line] = (f'{revision}:{source}', f'Exact source bytes match the hash in {name}.')
            else:
                for headline, (log, observations) in summary_sources[path].items():
                    if headline not in right:
                        continue
                    log_text = re.sub(r'\x1b\[[0-9;]*m', '', receipt(log))
                    assert all(item in log_text for item in observations)
                    entries[line] = (str(RECEIPTS / log), 'The archived runner summary matches the recorded counts.')
        assert seen_sources == set(source_rows)
        assert seen_faults == (set(cases) if path == prior else set())

    with (AUDIT / 'files.tsv').open() as stream:
        by_id = {
            row['file_id']: row['path']
            for row in csv.DictReader(stream, delimiter='\t')
            if row['snapshot'] == 'baseline' and row['path'] in readings
        }
    output = io.StringIO()
    out = csv.writer(output, delimiter='\t', lineterminator='\n')
    out.writerow('file_id start_byte end_byte first_line last_line coverage owner reading class initial_class'.split())
    with gzip.open(AUDIT / 'claims.tsv.gz', 'rt') as stream:
        for row in csv.DictReader(stream, delimiter='\t'):
            path = by_id.get(row['file_id'])
            if not path or row['class'] != 'U' or row['start_line'] != row['end_line']:
                continue
            finding = readings[path].get(int(row['start_line']))
            if finding:
                owner, reason = finding
                out.writerow([
                    row['file_id'], row['start_byte'], row['end_byte'], row['start_line'], row['end_line'],
                    'qualified', owner, reason, 'H', row['class'],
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
        raise ValueError('Connected Fast receipt ledger differs')
    print(f'{len(ledger.splitlines()) - 1} historical ranges verified.')
