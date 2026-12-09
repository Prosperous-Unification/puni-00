"""Locate scalar cells in recorded Bun equality diffs. Run from the repository root."""
import argparse
import collections
import csv
import gzip
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
LEDGER = HERE / 'bun-diff-receipts.tsv.gz'
ANSI = re.compile(rb'\x1b\[[0-9;]*m')
HUNK = re.compile(rb'@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@')
FIELD = re.compile(rb'"([A-Za-z][\w-]*)": (.+?)(?:,)?')
ENUM = re.compile(rb'(?:id|[a-zA-Z]+Id|type|kind|scope|status|code|error|reason|mode|state|format|version)')
ATOM = re.compile(rb'"[A-Za-z\d][A-Za-z\d_./:@-]{0,100}"')
SCALAR = re.compile(rb'(?:null|false|true|undefined|""|-?\d+(?:\.\d+)?|\[\]|\{\})')
MATCHER = re.compile(rb'error: expect\(received\)\.(toEqual|toStrictEqual|toMatchObject)\(expected\)')
CASE = re.compile(rb'\(fail\) .+')
OWNER = re.compile(rb'((?:[\w@.-]+/)*[\w.@-]+\.(?:test|spec)\.[cm]?[jt]sx?):')
SUMMARY = re.compile(rb'Ran [\d,]+ tests? across [\d,]+ files?\. \[[\d.ms]+\]')


def fields(row):
    if row.startswith(b'+ '):
        side = 'received'
    elif row.startswith(b'- '):
        side = 'expected'
    elif row.startswith(b'  '):
        side = 'common'
    else:
        return
    content = row[2:].strip()
    if re.fullmatch(rb'[\[\]{},\s]+', content):
        return side, 'punctuation'
    field = FIELD.fullmatch(content)
    if field:
        key, value = field.groups()
        if SCALAR.fullmatch(value):
            return side, 'scalar'
        if ((key, value) in {(b'readiness', b'"draft"'), (b'readiness', b'"ready"'),
                             (b'do', b'"delete_subtree"'), (b'do', b'"restore_subtree"')}
                or (ENUM.fullmatch(key) and ATOM.fullmatch(value))):
            return side, 'identifier'
    elif re.fullmatch(rb'"new-[0-9]+"', content.removesuffix(b',')):
        return side, 'identifier'
    elif SCALAR.fullmatch(content.removesuffix(b',')):
        return side, 'scalar'
    return side, None


def scan(lines, owners):
    """A hunk, its footer, its test frame, and its failed case identify one comparison."""
    if not re.fullmatch(rb'bun test v[\w.+-]+ \([a-f\d]+\)', lines[0]):
        return {}
    if not any(SUMMARY.fullmatch(line) for line in lines[-5:]):
        return {}
    recorded = [int(m[1]) for line in lines[-10:] if (m := re.fullmatch(rb'\s*(\d+) fail', line))]
    if len(recorded) != 1 or not recorded[0]:
        return {}
    failed_cases = sum(bool(CASE.fullmatch(line)) for line in lines)
    if failed_cases not in (recorded[0], recorded[0] * 2):
        return {}
    facts = {}
    owner = None
    for index, line in enumerate(lines):
        header = OWNER.fullmatch(line)
        if header:
            owner = header[1] if header[1] in owners else None
        match = MATCHER.fullmatch(line)
        if not owner or not match or index < 2 or not re.fullmatch(rb'\s*\^', lines[index - 1]):
            continue
        frame = re.fullmatch(rb'(\d+) \| (.*)', lines[index - 2])
        if not frame or b'.' + match[1] + b'(' not in frame[2]:
            continue
        cursor = index + 1
        if cursor >= len(lines) or lines[cursor] != b'':
            continue
        cursor += 1
        hunk = None
        previous_end = None
        changed = collections.Counter()
        evidence = {}
        while cursor < len(lines) and lines[cursor]:
            row = lines[cursor]
            bounds = HUNK.fullmatch(row)
            if bounds:
                if (hunk is not None and any(hunk)) or (hunk is None and changed):
                    break
                left, right = int(bounds[1]), int(bounds[3])
                if previous_end and (left < previous_end[0] or right < previous_end[1]):
                    break
                hunk = [int(bounds[2] or 1), int(bounds[4] or 1)]
                previous_end = left + hunk[0], right + hunk[1]
                cursor += 1
                continue
            parsed = fields(row)
            if parsed is None:
                break
            side, field = parsed
            if hunk is not None:
                hunk[0] -= side != 'received'
                hunk[1] -= side != 'expected'
                if min(hunk) < 0:
                    break
            changed[side] += 1
            if field:
                evidence[cursor] = (side, field)
            cursor += 1
        if cursor + 4 >= len(lines) or lines[cursor] or (hunk is not None and any(hunk)):
            continue
        negative = re.fullmatch(rb'- Expected\s+- (\d+)', lines[cursor + 1])
        positive = re.fullmatch(rb'\+ Received\s+\+ (\d+)', lines[cursor + 2])
        if not negative or not positive or lines[cursor + 3]:
            continue
        if not (changed['expected'] or changed['received']):
            continue
        if (int(negative[1]), int(positive[1])) != (changed['expected'], changed['received']):
            continue
        end = cursor + 4
        while end < len(lines) and re.match(rb'\s+at ', lines[end]):
            end += 1
        location = rb'(?:[/ (]|^)' + re.escape(owner) + b':' + frame[1] + rb':\d+\)?$'
        if end >= len(lines) or not CASE.fullmatch(lines[end]) or not any(
            re.search(location, stack) for stack in lines[cursor + 4:end]
        ):
            continue
        for at, (side, field) in evidence.items():
            facts[at] = owner.decode(), index + 1, end + 1, side, field
    return facts


def read_rows(name):
    path = HERE / name
    with (gzip.open(path, 'rt') if name.endswith('.gz') else path.open()) as stream:
        yield from csv.DictReader(stream, delimiter='\t')


def verify_runner(bun):
    with tempfile.TemporaryDirectory(prefix='bun-diff-control-') as scratch:
        path = Path(scratch) / 'sample.test.ts'
        path.write_text("""import { expect, test } from 'bun:test';
test('control', () => {
  const expected = Array.from({ length: 60 }, (_, i) => ({ id: 'x', value: i }));
  const received = expected.map((row, i) => i % 23 === 5 ? { id: 'y', value: -1 } : row);
  expect(received).toEqual(expected);
});
""")
        run = subprocess.run([bun, 'test', path.name], cwd=scratch, capture_output=True,
                             env={**os.environ, 'NO_COLOR': '1', 'FORCE_COLOR': '0'})
        assert run.returncode == 1
        lines = ANSI.sub(b'', run.stdout + run.stderr).splitlines()
        owners = {b'sample.test.ts'}
        accepted = scan(lines, owners)
        assert sum(v[3:] == ('received', 'scalar') for v in accepted.values()) == 3
        assert sum(v[3:] == ('expected', 'identifier') for v in accepted.values()) == 3
        assert sum(bool(HUNK.fullmatch(line)) for line in lines) >= 2
        start = next(i for i, line in enumerate(lines) if HUNK.fullmatch(line))
        for marker, replacement in [(lines[start], b'@@ -1,900 +1,900 @@'),
                                    (b'- Expected  - 6', b'- Expected  - 5'),
                                    (b'sample.test.ts:', b'different.test.ts:'),
                                    (b'error: expect(received).toEqual(expected)', b'Output example')]:
            assert marker in lines
            assert not scan([replacement if line == marker else line for line in lines], owners)
        assert fields(b'+    "notes": "run production migration",') == ('received', None)
        assert fields(b'+    "id": "123", executeNow()') == ('received', None)
        assert fields(b'+    "reason": "do this next",') == ('received', None)
        return len(accepted)


def verify_duplicate_receipts(files, claims):
    directory = ROOT / 'openspec/changes/set-step-node-parallelism/evidence/duplicate-2026-10-17'
    pins = {r['path']: r['git_blob'] for r in files.values()}
    def pinned(path):
        raw = path.read_bytes()
        if hashlib.sha1(b'blob ' + str(len(raw)).encode() + b'\0' + raw).hexdigest() != pins[str(path.relative_to(ROOT))]:
            raise ValueError('Historical input differs from the frozen object: ' + path.name)
        return raw

    reviewed = list(read_rows('duplicate-journal-claims.tsv'))
    if [tuple(r[k] for k in ('file_id', 'start_byte', 'end_byte', 'first_line', 'last_line', 'initial')) for r in reviewed] != claims:
        raise ValueError('Duplicate journal range coverage differs from the frozen inventory')
    if any(not (ROOT / r['owner']).exists() for r in reviewed):
        raise ValueError('Duplicate journal evidence owner missing')
    expected = json.loads(pinned(directory / 'mutation-receipts.json'))
    paths = sorted(directory.glob('mutation-*.txt'))
    if not expected or {p.stem.removeprefix('mutation-') for p in paths} != {r['fault'] for r in expected} or len(paths) != len(expected):
        raise ValueError('Duplicate fault inventory differs from its captures')

    def check(row, lines):
        usage = json.loads(lines[-1])
        fails = [line for line in lines if line.startswith('(fail) ')]
        count, = [int(m[1]) for line in lines[-10:] if (m := re.fullmatch(r' *(\d+) fail', line))]
        if not fails or len(fails) != count or fails != row['observed']:
            raise ValueError('Failed case names disagree: ' + row['fault'])
        if usage['exitCode'] != row['exitCode'] or row['exitCode'] != 1 or usage['sampledPeakBytes'] != row['sampledPeakBytes']:
            raise ValueError('Process receipt disagrees: ' + row['fault'])
        return count

    failures = 0
    for row in expected:
        lines = pinned(directory / ('mutation-' + row['fault'] + '.txt')).decode().splitlines()
        failures += check(row, lines)
    try:
        check({**row, 'observed': []}, lines)
    except ValueError as error:
        assert 'Failed case names disagree' in str(error)
    else:
        raise ValueError('An exit-1 capture without matching failing cases qualified')
    return {'mutants': len(expected), 'reportedFailureOccurrences': failures,
            'peakBytes': max(r['sampledPeakBytes'] for r in expected)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bun', default=shutil.which('bun'))
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    control = verify_runner(args.bun)
    files = {r['file_id']: r for r in read_rows('files.tsv') if r['snapshot'] == 'baseline'}
    owners = {r['path'].encode() for r in files.values() if r['git_mode'] == '100644'}
    selected = {r['file_id']: [] for r in read_rows('text-record-files.tsv.gz')
                if r['format_or_provenance'] == 'bun-test-transcript'}
    journal_id, = [i for i, r in files.items() if r['path'] == 'openspec/changes/set-step-node-parallelism/verify.md']
    journal_claims = []
    for r in read_rows('claims.tsv.gz'):
        if r['file_id'] == journal_id and 981 <= int(r['start_line']) <= 1019:
            journal_claims.append(tuple(r[k] for k in ('file_id', 'start_byte', 'end_byte', 'start_line', 'end_line', 'class')))
        if r['class'] == 'U' and r['file_id'] in selected:
            selected[r['file_id']].append(r)
    result = ['span\towner\tassertion_line\tfailure_line\tsides\tcell_types']
    counts = collections.Counter()
    for file_id, claims in selected.items():
        if not claims:
            continue
        blob = files[file_id]['git_blob']
        raw = subprocess.check_output(['git', 'cat-file', 'blob', blob], cwd=ROOT)
        lines = raw.split(b'\n')
        facts = scan([ANSI.sub(b'', s.rstrip(b'\r')) for s in lines], owners)
        for r in claims:
            first, last = int(r['start_line']) - 1, int(r['end_line'])
            entries = [facts.get(i) for i in range(first, last)]
            if not entries or any(e is None for e in entries) or len({e[:3] for e in entries}) != 1:
                continue
            owner, assertion, failure = entries[0][:3]
            span = file_id + ':' + r['start_byte'] + '-' + r['end_byte']
            result.append('\t'.join([span, owner, str(assertion), str(failure),
                                    ','.join(sorted({e[3] for e in entries})),
                                    ','.join(sorted({e[4] for e in entries}))]))
            counts[file_id] += 1
    payload = ('\n'.join(result) + '\n').encode()
    if args.write:
        LEDGER.write_bytes(gzip.compress(payload, mtime=0))
    elif gzip.decompress(LEDGER.read_bytes()) != payload:
        raise ValueError('Bun comparison receipt ranges differ')
    print(json.dumps({'matchedRanges': sum(counts.values()), 'captures': len(counts),
                      'runnerControlCells': control, 'duplicateReceipts': verify_duplicate_receipts(files, journal_claims)}))


if __name__ == '__main__':
    main()
