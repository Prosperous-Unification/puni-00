"""Verify copied failure evidence against its own checkpoint and the immutable historical report."""
import argparse
import csv
import gzip
import json
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BASE = json.loads((HERE / 'protocol.json').read_text())['baseline']
CHANGE = 'openspec/changes/adopt-failure-reporting/'
REPORT = CHANGE + 'verify.md'
SPEC = CHANGE + 'specs/failure-reporting/spec.md'
TEST = 'libs/shared/domain/failures/src/report-failure.test.ts'


def original(path):
    return subprocess.check_output(['git', 'show', BASE + ':' + path], cwd=ROOT).decode()


def cells(line):
    return [part.strip() for part in line.strip().strip('|').split('|')]


def recorded_fault(line):
    proof, fault, test, observed, artifacts = cells(line)
    files = re.findall(r'`([\w-]+\.(?:out|patch))`', artifacts)
    rest = re.sub(r"`[\w-]+\.(?:out|patch)`|in the attempt's evidence directory|\band\b|[,;\s]", '', artifacts)
    if not files or rest:
        raise ValueError('Unaccounted artifact reference: ' + artifacts)
    return proof, fault, test, observed, tuple(files)


def checkpoint_edits(source):
    lines = source.splitlines(keepends=True)
    records = {record[0]: (record, n) for n in range(52, 62)
               for record in [recorded_fault(lines[n - 1])]}
    spans = []
    # Lines are inclusive, one-based, in the pinned revision.
    for first, last in [(168, 172), (211, 214), (279, 285)]:
        keys = []
        for n in range(first + 2, last + 1):
            record = recorded_fault(lines[n - 1])
            if records[record[0]][0] != record:
                raise ValueError('Diagnostic, test or evidence differs at line ' + str(n))
            keys.append(record[0].split()[0])
            spans.append((n, n, records[record[0]][1], 'The summary records the same proof, fault, named test, diagnostic and artifact names.'))
        lines[first - 1:last] = [f'[{keys[0]}–{keys[-1]} fault records](#5-failure-proofs)\n'] + [''] * (last - first)
    reference = lines[136:147]
    if len(reference) != 11 or reference[0] != '```text\n' or reference[-1] != '```\n':
        raise ValueError('Missing complete slice D baseline')
    if lines[68:79] == reference or '163 rows, 80 distinct files' not in ''.join(lines[68:79]):
        raise ValueError('Slice B must retain its different inventory baseline')
    for first in [180, 222, 253]:
        if lines[first - 1:first + 10] != reference:
            raise ValueError('A separate checkpoint reported different results: ' + str(first))
        for offset in range(1, 10):
            spans.append((first + offset, first + offset, 137 + offset,
                          'Same suite counts and inventory-pin observations as slice D; this checkpoint still records its own baseline.'))
        lines[first - 1:first + 10] = ['[Same results as the slice D baseline.](#slice-d--redaction-policy)\n'] + [''] * 10
    return ''.join(lines), spans


def artifact(path, content, write):
    if write:
        path.write_bytes(content)
    elif path.read_bytes() != content:
        raise ValueError('Mismatch at ' + str(path))


def run(write):
    source = original(REPORT)
    revised, spans = checkpoint_edits(source)
    if write and (ROOT / REPORT).read_bytes() not in {source.encode(), revised.encode()}:
        raise ValueError('Refusing to overwrite changes outside the compared records')
    artifact(ROOT / REPORT, revised.encode(), write)
    sources = {REPORT: source, SPEC: original(SPEC)}
    files = {r['path']: r['file_id'] for r in csv.DictReader((HERE / 'files.tsv').read_text().splitlines(), delimiter='\t')
             if r['snapshot'] == 'baseline' and r['path'] in sources}
    assert len(files) == 2
    checks = [(files[REPORT], a, b, BASE + ':' + REPORT + '#L' + str(other), reading, 'H')
              for a, b, other, reading in spans]
    first_requirement = sources[SPEC].split('### Requirement: Unknown failures disclose', 1)[0]
    checks.append((files[SPEC], 3, len(first_requirement.rstrip().splitlines()), TEST,
                   'The object and primitive cases each observe one library call with the thrown value and a shared nonempty occurrence ID. A discarded extra capture failed both cases.', 'M'))
    rows = ['file_id\tstart_byte\tend_byte\tfirst_line\tlast_line\tcoverage\towner\treading\tclass\tinitial_class']
    with gzip.open(HERE / 'claims.tsv.gz', 'rt') as stream:
        for r in csv.DictReader(stream, delimiter='\t'):
            if r['file_id'] not in files.values():
                continue
            for fid, a, b, owner, reading, label in checks:
                if fid == r['file_id'] and a <= int(r['start_line']) <= int(r['end_line']) <= b:
                    rows.append('\t'.join([fid, r['start_byte'], r['end_byte'], r['start_line'], r['end_line'], 'qualified', owner, reading, label, r['class']]))
    text = ('\n'.join(rows) + '\n').encode()
    ledger = HERE / 'reporting-checkpoints.tsv.gz'
    if write:
        ledger.write_bytes(gzip.compress(text, mtime=0))
    elif gzip.decompress(ledger.read_bytes()) != text:
        raise ValueError('Claim ledger differs')
    print(len(rows) - 1, 'original claim ranges;', len(source.encode()) - len(revised.encode()), 'report bytes removed')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    run(parser.parse_args().write)
