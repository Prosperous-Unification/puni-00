"""Index archived process receipts and check exactly named peak measurements."""

import argparse
import csv
import gzip
import io
import json
import re
import subprocess
from collections import defaultdict
from pathlib import Path, PurePosixPath

AUDIT = Path(__file__).resolve().parent
ROOT = AUDIT.parents[1]
PACKET = 'openspec/changes/automatic-trusted-activation/'
FIELDS = {'command', 'exitCode', 'peakProcessTreeKiB', 'ceilingKiB'}
PEAK = re.compile(r'(?<![\w,])(\d{4,}|\d{1,3}(?:,\d{3})+)\s+KiB\b')
LOG = re.compile(r'\b([a-z][\w-]*\.log)(?:\.json)?\b')
EXIT = re.compile(r'\bexit\s+(-?\d+)\b')


def read_blob(git, oid):
    git.stdin.write(oid.encode() + b'\n')
    git.stdin.flush()
    identity, kind, size = git.stdout.readline().split()
    if identity.decode() != oid or kind != b'blob':
        raise ValueError(f'Invalid Git blob {oid}')
    raw = git.stdout.read(int(size))
    if len(raw) != int(size) or git.stdout.read(1) != b'\n':
        raise ValueError(f'Incomplete Git blob {oid}')
    return raw


def verify_receipt(item):
    command = item['command']
    if not isinstance(command, list) or not command or any(
        not isinstance(arg, str) or not arg for arg in command
    ):
        raise ValueError('Process receipt lacks an argument vector')
    exit_code, peak, ceiling = (item[name] for name in ('exitCode', 'peakProcessTreeKiB', 'ceilingKiB'))
    if type(exit_code) is not int or exit_code not in (-9, 0, 1):
        raise ValueError('Unknown recorded process outcome')
    if type(peak) is not int or peak <= 0 or type(ceiling) is not int or ceiling != 921600:
        raise ValueError('Invalid process-tree measurement')
    if (exit_code == -9) != (peak > ceiling):
        raise ValueError('Termination and sampled ceiling disagree')
    return exit_code, peak, ceiling


def reading(text, candidates):
    if len(LOG.findall(text)) != 1 or len(PEAK.findall(text)) != 1:
        return None
    name, = LOG.findall(text)
    peaks = int(PEAK.findall(text)[0].replace(',', ''))
    exits = [int(value) for value in EXIT.findall(text)]
    if len(exits) > 1:
        return None
    matching = [
        path for path, exit_code, peak in candidates.get(name, [])
        if peak == peaks and (not exits or exit_code == exits[0])
    ]
    return matching[0] if len(matching) == 1 else None


def controls():
    named = {'probe.log': [('probe.log.json', 1, 382120)]}
    correct = 'probe.log exit **1**, sampled peak **382,120 KiB**'
    clean = correct.replace('**', '')
    assert reading(clean, named) == 'probe.log.json'
    assert reading(clean.replace('382,120', '382,121'), named) is None
    assert reading(clean.replace('exit 1', 'exit 0'), named) is None
    assert reading(clean, {'probe.log': named['probe.log'] * 2}) is None
    verify_receipt({'command': ['bun'], 'exitCode': 1, 'peakProcessTreeKiB': 382120, 'ceilingKiB': 921600})
    try:
        verify_receipt({'command': ['bun'], 'exitCode': 0, 'peakProcessTreeKiB': 950000, 'ceilingKiB': 921600})
    except ValueError:
        pass
    else:
        raise ValueError('Accepted a successful run above the sampled ceiling')


def catalog():
    output, spans = io.StringIO(), io.StringIO()
    writer = csv.writer(output, delimiter='\t', lineterminator='\n', quotechar=None, quoting=csv.QUOTE_NONE)
    claims = csv.writer(spans, delimiter='\t', lineterminator='\n')
    writer.writerow('receipt receipt_blob transcript transcript_blob exit_code peak_kib ceiling_kib argv_json'.split())
    claims.writerow('file_id start_byte end_byte first_line last_line coverage owner reading class initial_class'.split())
    with (AUDIT / 'files.tsv').open() as stream:
        index = {
            row['path']: row for row in csv.DictReader(stream, delimiter='\t')
            if row['snapshot'] == 'baseline' and row['git_mode'] == '100644'
            and row['path'].startswith(PACKET)
        }
    by_name = defaultdict(list)
    with subprocess.Popen(
        ['git', 'cat-file', '--batch'], cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
    ) as git:
        for path, row in index.items():
            if not path.startswith(PACKET + 'evidence/') or not path.endswith('.log.json'):
                continue
            item = json.loads(read_blob(git, row['git_blob']))
            if not isinstance(item, dict) or item.keys() != FIELDS:
                continue
            exit_code, peak, ceiling = verify_receipt(item)
            transcript = path.removesuffix('.json')
            writer.writerow([
                path, row['git_blob'], transcript, index[transcript]['git_blob'],
                exit_code, peak, ceiling, json.dumps(item['command'], separators=(',', ':')),
            ])
            by_name[PurePosixPath(transcript).name].append((path, exit_code, peak))
        report = index[PACKET + 'verify.md']
        source = read_blob(git, report['git_blob'])
        git.stdin.close()
        if git.wait():
            raise RuntimeError('Could not read original command receipts')
    with gzip.open(AUDIT / 'claims.tsv.gz', 'rt') as stream:
        for row in csv.DictReader(stream, delimiter='\t'):
            if row['file_id'] != report['file_id']:
                continue
            start, end = int(row['start_byte']), int(row['end_byte'])
            phrase = source[start:end].decode().replace('**', '')
            owner = reading(phrase, by_name)
            if owner:
                claims.writerow([
                    row['file_id'], start, end, row['start_line'], row['end_line'],
                    'partial', owner, 'Archived receipt matches the sole named log and sampled peak. '
                    'An explicit exit also agrees when present. Other claims in this span need independent evidence.',
                    'H', row['class'],
                ])
    return output.getvalue(), spans.getvalue()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--write', action='store_true')
    mode.add_argument('--verify', action='store_true')
    args = parser.parse_args()
    controls()
    receipt_rows, claim_rows = catalog()
    for name, content in (
        ('process-receipt-catalog.tsv', receipt_rows), ('process-receipt-claims.tsv', claim_rows),
    ):
        file = AUDIT / name
        if args.write:
            file.write_bytes(content.encode())
        elif file.read_bytes() != content.encode():
            raise ValueError(f'Archived process receipt audit changed: {name}')
    print(receipt_rows.count('\n') - 1, 'process receipts;', claim_rows.count('\n') - 1, 'partial claim matches')
