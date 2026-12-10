"""Bind the pruned OCI tables and helper-image summary ranges to their evidence."""
import argparse
import csv
import gzip
import io
import json
from pathlib import Path
import re
import subprocess

STUDY = Path(__file__).resolve().parent
ROOT = STUDY.parents[1]
BASE = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1'
PACKET = 'openspec/changes/observability-environment-parity'
DOC = f'{PACKET}/verify.md'
CHECKPOINT = f'{PACKET}/evidence/object-store-archive-checkpoint.json'
HELPERS = f'{PACKET}/evidence/task25c4a'
NAME = 'object-store-checkpoint-ranges.tsv'


def git(revision, path):
    return subprocess.check_output(['git', 'show', f'{revision}:{path}'], cwd=ROOT)


def ranges():
    original = git(BASE, DOC)
    current = (ROOT / DOC).read_text()
    checkpoint = json.loads((ROOT / CHECKPOINT).read_bytes())
    archive = checkpoint['archive']
    lock = json.loads(git('1ade5dd85590f08da42641bc5d1d52be43ff9f39', 'infra/versions/toolchain.json'))
    assert (archive['image'], archive['manifest']) == (
        lock['runtimeImages']['objectStore']['name'], lock['runtimeImages']['objectStore']['digest']
    )
    chapters = {
        'Actual existing archive control', 'Single actual retained-archive positive',
        'Authorized retained-archive regression control',
    }
    scoped = False
    rows = {}
    headers = set()
    for line, text in enumerate(original.decode().splitlines(), 1):
        if title := re.match(r'^#{1,5} (.+)$', text):
            scoped = title[1] in chapters
        if scoped and text.startswith('| ') and not text.startswith('| ---') and text not in current:
            cells = [value.strip().replace('`', '') for value in text.strip('|').split('|')]
            if cells[0] in ('Identity/account', 'Identity', 'Layer SHA256 (ordered)', 'Account'):
                headers.add(line)
            if cells[0] in ('Manifest', 'Locked manifest', 'Image'):
                value = lock['runtimeImages']['objectStore']['name' if cells[0] == 'Image' else 'digest']
                assert cells[1] == value
                owner = '1ade5dd85590f08da42641bc5d1d52be43ff9f39:infra/versions/toolchain.json'
                detail = 'The historical OCI name or manifest digest also matches the committed toolchain lock.'
            else:
                owner = CHECKPOINT
                detail = 'The checked historical data reconstructs this original table row without an archive-byte replay.'
            rows[line] = (owner, detail)

    proof_path = f'{HELPERS}/proofs.json'
    proofs = json.loads(git(BASE, proof_path))
    assert len(proofs) == 21
    assert sum(len(row['failedTests']) for row in proofs) == 42
    assert sum(round(row['seconds'] * 1000) for row in proofs) == 34421
    captures = {
        '21 isolated production-path mutations': (
            proof_path, 'The roster records 21 faults, 42 named events and 34.421 aggregate seconds.'
        ),
        'Observed [121 pass / 0 fail': (
            f'{HELPERS}/final-focused.log', 'The retained focused and caller logs match the reported Bun summaries.'
        ),
        'The [restored five-case run]': (
            f'{HELPERS}/fix1/focused-restored.log', 'The retained Bun output confirms five passes, 65 filters and 71 assertions.'
        ),
    }
    for line, text in enumerate(original.decode().splitlines(), 1):
        for key, evidence in captures.items():
            if key in text:
                rows[line] = evidence
                break
    for filename, expected in [
        ('final-focused.log', ['121 pass', '0 fail', '121 expect() calls']),
        ('final-caller.log', ['23 pass', '46 filtered out', '0 fail', '236 expect() calls']),
        ('fix1/focused-restored.log', ['5 pass', '65 filtered out', '0 fail', '71 expect() calls']),
    ]:
        path = f'{HELPERS}/{filename}'
        log = git(BASE, path)
        assert log == (ROOT / path).read_bytes()
        assert re.findall(r'^ +(\d+ (?:pass|fail|filtered out|expect\(\) calls))$', log.decode(), re.M) == expected

    with (STUDY / 'files.tsv').open() as stream:
        file_id, = [row['file_id'] for row in csv.DictReader(stream, delimiter='\t')
                    if row['snapshot'] == 'baseline' and row['path'] == DOC]
    result = io.StringIO()
    out = csv.writer(result, delimiter='\t', lineterminator='\n')
    out.writerow('file_id start_byte end_byte first_line last_line coverage owner reading class initial_class'.split())
    with gzip.open(STUDY / 'claims.tsv.gz', 'rt') as stream:
        for row in csv.DictReader(stream, delimiter='\t'):
            first, last = int(row['start_line']), int(row['end_line'])
            if row['file_id'] != file_id or row['class'] != 'U' or first != last or first not in rows:
                continue
            low, high = int(row['start_byte']), int(row['end_byte'])
            wording = original[low:high].decode()
            if not wording.startswith('|') and not re.search(
                r'34\.421s|121 pass / 0 fail|passed5 / filtered65', wording
            ):
                continue
            owner, detail = rows[first]
            kind = 'X' if first in headers else 'H'
            out.writerow([file_id, low, high, first, last, 'qualified', owner, detail, kind, row['class']])
    return result.getvalue()


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Verification requires Python assertions')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    ledger = ranges()
    path = STUDY / NAME
    if args.write:
        path.write_text(ledger)
    elif path.read_text() != ledger:
        raise ValueError('Object-store checkpoint ledger differs')
    print(f'{len(ledger.splitlines()) - 1} historical ranges verified.')
