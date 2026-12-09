"""Check the identities and arithmetic of historical OpenSpec validation receipts."""
import argparse
import csv
import gzip
import io
import json
import re
import subprocess
from collections import Counter
from pathlib import Path

AUDIT = Path(__file__).resolve().parent
ROOT = AUDIT.parents[1]
COUNTS = ('items', 'passed', 'failed')


def read_report(raw):
    if b'"byType"' not in raw or b'"totals"' not in raw:
        return None
    try:
        text = raw.decode().strip()
        report, end = json.JSONDecoder().raw_decode(text)
        tail = text[end:].strip()
        meter = json.loads(tail) if tail else None
    except (ValueError, UnicodeError):
        return None
    if not isinstance(report, dict):
        return None
    if tail and (not isinstance(meter, dict) or type(meter.get('exitCode')) is not int or
                 not {'ceilingBytes', 'peakProcessTreeKiB', 'sampledPeakBytes'} & meter.keys()):
        return None
    summary = report.get('summary', report)
    if not isinstance(summary, dict) or not {'totals', 'byType'} <= summary.keys():
        return None
    totals = summary['totals']
    groups = summary['byType']
    assert groups and set(groups) <= {'spec', 'change'}
    for group in [totals, *groups.values()]:
        assert all(type(group[k]) is int and group[k] >= 0 for k in COUNTS)
        assert group['items'] == group['passed'] + group['failed']
    assert all(totals[k] == sum(group[k] for group in groups.values()) for k in COUNTS)
    shape = 'summary'
    issues = ''
    if 'items' in report:
        shape = 'itemized'
        entries = report['items']
        assert isinstance(entries, list)
        assert all(isinstance(e['id'], str) and e['id'] and e['type'] in groups and
                   type(e['valid']) is bool for e in entries)
        assert len({(e['type'], e['id']) for e in entries}) == len(entries)
        for kind, counts in groups.items():
            matching = [e for e in entries if e['type'] == kind]
            assert counts['items'] == len(matching)
            assert counts['passed'] == sum(e['valid'] for e in matching)
        issues = sum(len(e['issues']) for e in entries)
    exit_code = report.get('exitCode', report.get('exit', ''))
    if meter is not None:
        exit_code = meter['exitCode']
    assert exit_code == '' or type(exit_code) is int
    return [shape, *[totals[k] for k in COUNTS], issues, exit_code]


def census():
    with (AUDIT / 'files.tsv').open() as stream:
        files = [r for r in csv.DictReader(stream, delimiter='\t') if
                 r['snapshot'] == 'baseline' and r['path'].startswith('openspec/changes/')
                 and r['path'].endswith(('.json', '.txt', '.log'))]
    output = io.StringIO()
    writer = csv.writer(output, delimiter='\t', lineterminator='\n')
    writer.writerow(['path', 'git_blob', 'shape', *COUNTS, 'issues', 'recorded_exit'])
    shapes = Counter()
    with subprocess.Popen(['git', 'cat-file', '--batch'], cwd=ROOT, stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE) as git:
        try:
            for row in files:
                oid = row['git_blob']
                git.stdin.write((oid + '\n').encode())
                git.stdin.flush()
                found, kind, size = git.stdout.readline().split()
                assert found.decode() == oid and kind == b'blob'
                raw = git.stdout.read(int(size))
                assert git.stdout.read(1) == b'\n'
                try:
                    record = read_report(raw)
                except (AssertionError, KeyError, ValueError, TypeError) as failure:
                    raise ValueError('Inconsistent OpenSpec receipt: ' + row['path']) from failure
                if record is not None:
                    writer.writerow([row['path'], oid, *record])
                    shapes[record[0]] += 1
        finally:
            git.stdin.close()
        assert git.wait() == 0
    return output.getvalue().encode(), len(files), shapes


def check_capture():
    revision = json.loads((AUDIT / 'protocol.json').read_text())['baseline']
    original = subprocess.check_output(['git', 'show', revision +
        ':openspec/changes/dev-observability/verify.md'], cwd=ROOT)
    blocks = re.findall(rb'^`{3}json\n(.*?)^`{3}$', original, re.M | re.S)
    [capture] = blocks
    assert capture == (ROOT / 'tools/tool-observability-stack/fixtures/dev-rollout-2026-10-25.json').read_bytes()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    check_capture()
    body, files, shapes = census()
    target = AUDIT / 'validation-receipts.tsv.gz'
    if args.write:
        target.write_bytes(gzip.compress(body, mtime=0))
    else:
        assert gzip.decompress(target.read_bytes()) == body
    print({'candidates': files, **shapes})
