"""Join the original full-context sessions to the historical governance-text diff."""
import argparse
import csv
import difflib
import gzip
import hashlib
import io
import json
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]


def read_table(path):
    with (gzip.open(path, 'rt') if path.suffix == '.gz' else path.open()) as stream:
        return list(csv.DictReader(stream, delimiter='\t'))


def union_size(ranges):
    total = last = 0
    for start, stop in sorted(ranges):
        total += max(0, stop - max(last, start))
        last = max(last, stop)
    return total


def blob_bytes(oid):
    return subprocess.check_output(['git', 'cat-file', 'blob', oid], cwd=ROOT)


def read_intervals(body, reads):
    lines = body.split(b'\n')
    starts = [0]
    for line in lines:
        starts.append(starts[-1] + len(line) + 1)
    intervals = []
    for read in reads:
        first = read['from'] - 1
        count = read['n']
        returned = b'\n'.join(lines[first:first + count])
        if len(lines) != read['total'] or hashlib.sha256(returned).hexdigest() != read['contentHash']:
            raise ValueError('Read differs from the full-condition Git blob at ' + read['path'])
        intervals.append((starts[first], starts[first] + len(returned)))
    return intervals


def changed_ranges(body, current, delivered):
    before = body.splitlines(keepends=True)
    after = current.splitlines(keepends=True)
    offsets = [0]
    for line in before:
        offsets.append(offsets[-1] + len(line))
    overlap = []
    for tag, lo, hi, _, _ in difflib.SequenceMatcher(None, before, after, autojunk=False).get_opcodes():
        if tag not in ('delete', 'replace'):
            continue
        for start, stop in delivered:
            left, right = max(start, offsets[lo]), min(stop, offsets[hi])
            if left < right:
                overlap.append((left, right))
    return overlap


def verify_read_accounting():
    original = 'one\nvalue π\ntail\n'.encode()
    line = 'value π'.encode()
    read = {'from': 2, 'n': 1, 'total': 4, 'path': 'example.md',
            'contentHash': hashlib.sha256(line).hexdigest()}
    delivered = read_intervals(original, [read, read])
    if union_size(delivered) != len(line):
        raise ValueError('Repeated partial reads counted more bytes than were returned')
    if changed_ranges(original, original.replace(b'tail', b'changed tail'), delivered):
        raise ValueError('Charged an unread change to the worker')
    if union_size(changed_ranges(original, original.replace(line, b'changed'), delivered)) != len(line):
        raise ValueError('Lost a multibyte character or counted the undelivered newline')
    try:
        read_intervals(original, [{**read, 'from': 1}])
    except ValueError:
        return
    raise ValueError('A shifted Read matched the recorded digest')


def measure():
    changes = read_table(HERE / 'text-changes.tsv')
    by_path = {r['path']: r for r in changes}
    calendar_paths = {r['path']: r for r in read_table(HERE / 'strict-exposure-paths.tsv.gz') if r['snapshot'] == 'baseline'}
    checker_paths = {r['path']: r for r in read_table(HERE / 'skill-links-trial/exposure-paths.tsv.gz') if r['arm'] == 'A'}
    checker = json.loads(gzip.decompress((HERE / 'skill-links-trial/exposure.json.gz').read_bytes()))
    calendar = json.loads((HERE / 'strict-exposure.json').read_text())
    full = [s for s in checker['sessions'] if s['arm'] == 'A']
    cal = [s for s in calendar['sessions'] if s['arm'] == 'A']
    if len(full) != 3 or len(cal) != 3:
        raise ValueError('Expected the six original full-context sessions')
    reads = defaultdict(list)
    for s in full:
        for r in s['observations']:
            if r['status'] == 'opened' and r['path'] in by_path:
                reads[r['path']].append(r)
    if any(r['path'] in by_path for s in cal for r in s['reads']):
        raise ValueError('Additional calendar Read ranges require separate decoding')
    root = next(r for r in checker['injections']['A'] if r['path'] == 'AGENTS.md')
    if any(s['root'] != {k: root[k] for k in ('path', 'bytes', 'sha256')} for s in cal):
        raise ValueError('Full-condition root sizes differ')
    direct_ranges = {}
    summary = defaultdict(Counter)
    out = io.StringIO()
    writer = csv.writer(out, delimiter='\t', lineterminator='\n')
    writer.writerow('path cohort before_bytes after_bytes direct_body_bytes direct_body_bytes_on_changed_lines'.split())
    for row in changes:
        path, oid = row['path'], row['before_blob']
        before, after = int(row['before_bytes']), int(row['after_bytes'])
        cal_path = calendar_paths[path] if oid != '-' else {}
        check_path = checker_paths.get(path, {})
        returned = affected = 0
        if path == root['path'] or reads[path]:
            body = blob_bytes(oid)
            intervals = read_intervals(body, reads[path])
            if path == root['path']:
                if body != root['text'].encode():
                    raise ValueError('Injected root differs from the original')
                intervals.append((0, len(body)))
            cohort = 'read-or-root'
            # Intersect in original-file coordinates. A changed line can retain words after editing.
            returned = union_size(intervals)
            current = blob_bytes(row['after_blob']) if row['after_blob'] != '-' else b''
            if row['after_blob'] != '-' and hashlib.sha1(b'blob ' + str(len(current)).encode() + b'\0' + current).hexdigest() != row['after_blob']:
                raise ValueError('Historical candidate blob does not match: ' + path)
            edited = changed_ranges(body, current, intervals)
            affected = union_size(edited)
            direct_ranges[path] = (intervals, edited)
        elif oid == '-':
            cohort = 'added-after-trial'
        elif int(cal_path['A_catalog_entries']) or int(check_path.get('catalog_mentions', 0)):
            cohort = 'catalog-only'
        elif int(cal_path['A_glob_names']) or int(check_path.get('glob_mentions', 0)):
            cohort = 'filename-only'
        else:
            cohort = 'no-direct-observation'
        writer.writerow([path, cohort, before, after, returned, affected])
        summary[cohort].update(files=1, reduction=before-after, direct_bytes=returned, changed_line_bytes=affected)
    indexed = {row['file_id']: row['path'] for row in read_table(HERE / 'files.tsv')
               if row['snapshot'] == 'baseline' and row['path'] in direct_ranges}
    claims = io.StringIO()
    spans = csv.writer(claims, delimiter='\t', lineterminator='\n')
    spans.writerow('file_id path start_byte end_byte initial_class direct_bytes direct_bytes_on_changed_lines'.split())
    with gzip.open(HERE / 'claims.tsv.gz', 'rt') as stream:
        for row in csv.DictReader(stream, delimiter='\t'):
            path = indexed.get(row['file_id'])
            if path is None:
                continue
            start, stop = int(row['start_byte']), int(row['end_byte'])
            counts = [union_size((max(start, a), min(stop, b)) for a, b in ranges if a < stop and b > start)
                      for ranges in direct_ranges[path]]
            if counts[0]:
                assert 0 <= counts[1] <= counts[0] <= stop - start
                spans.writerow([row['file_id'], path, start, stop, row['class'], *counts])
    return {'pruning-exposure.tsv.gz': out.getvalue().encode(),
            'pruning-exposure-spans.tsv.gz': claims.getvalue().encode()}, dict(summary)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    flags = parser.add_mutually_exclusive_group(required=True)
    flags.add_argument('--write', action='store_true')
    flags.add_argument('--verify', action='store_true')
    args = parser.parse_args()
    verify_read_accounting()
    ledgers, summary = measure()
    for name, raw in ledgers.items():
        output = HERE / name
        if args.write:
            output.write_bytes(gzip.compress(raw, mtime=0))
        elif gzip.decompress(output.read_bytes()) != raw:
            raise ValueError('Original reads and current changes differ from ' + name)
    print(json.dumps(summary, indent=2))
