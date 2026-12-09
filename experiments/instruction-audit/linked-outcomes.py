"""Check explicit pass/fail pairs against their same-line, repository-owned receipts."""

import argparse
import csv
import gzip
import io
import json
import posixpath
import re
import subprocess
from collections import Counter
from pathlib import Path
from urllib.parse import unquote

AUDIT = Path(__file__).resolve().parent
REPO = AUDIT.parents[1]
PAIR = re.compile(rb'\b(\d+)\s+pass(?:ed)?\s*[,;/]\s*(\d+)\s+fail(?:ed)?\b', re.I)
LINK = re.compile(rb'\]\(([^\s()?#]+\.(?:json|log|txt))\)')
LITERAL_PATH = re.compile(rb'`([^\s`]+\.(?:json|log|txt))`')
ANSI = re.compile(r'\x1b\[[0-9;]*[A-Za-z]')


def read_blob(oid):
    return subprocess.check_output(['git', 'cat-file', 'blob', oid], cwd=REPO)


def parse_receipt(raw):
    text = ANSI.sub('', raw.decode('utf-8'))
    if text.lstrip().startswith('{'):
        try:
            report = json.loads(text)
        except ValueError:
            return None
        summary = report.get('summary', report)
        if not isinstance(summary, dict):
            return None
        totals = summary.get('totals')
        if not isinstance(totals, dict):
            return None
        items = report.get('items')
        if items is None:
            grouped = summary.get('byType')
            if not isinstance(grouped, dict) or set(grouped) != {'spec', 'change'}:
                return None
            if not all(isinstance(group, dict) and set(group) == {'items', 'passed', 'failed'}
                       and all(type(n) is int and n >= 0 for n in group.values())
                       and group['items'] == group['passed'] + group['failed']
                       for group in grouped.values()):
                return None
            if {k: sum(group[k] for group in grouped.values()) for k in ['items', 'passed', 'failed']} != totals:
                raise ValueError('OpenSpec totals differ from grouped summary')
            return ('openspec-grouped-summary', totals['passed'], totals['failed'])
        if not isinstance(items, list) or not items or not all(
            isinstance(entry, dict) and isinstance(entry.get('valid'), bool)
            for entry in items
        ):
            return None
        passed = sum(entry['valid'] for entry in items)
        failed = len(items) - passed
        if totals != {'items': len(items), 'passed': passed, 'failed': failed}:
            raise ValueError('OpenSpec totals differ from individual items')
        return ('openspec', passed, failed)

    # A filtered-out case was never run. Bun includes skipped/todo cases in its total.
    lines = [re.sub(r'^(?:[\w@./-]+:)?\s*', '', line).rstrip() for line in text.splitlines()]
    vitest = [re.fullmatch(r'Tests\s+(.+?)\s+\((\d+)\)', line) for line in lines]
    suites = [row for row in vitest if row]
    if len(suites) == 1 and any(line.startswith('Test Files ') for line in lines) and any(
            re.match(r'Duration\s+\d', line) for line in lines):
        fields = suites[0][1].split('|')
        parsed = [re.fullmatch(r'(\d+) (passed|failed|skipped|todo)', field.strip()) for field in fields]
        if all(parsed):
            totals = {field[2]: int(field[1]) for field in parsed}
            if len(totals) == len(fields) and sum(totals.values()) == int(suites[0][2]):
                return ('vitest', totals.get('passed', 0), totals.get('failed', 0))
    runs = [n for n, line in enumerate(lines) if re.fullmatch(
        r'Ran [\d,]+ tests? across [\d,]+ files?\. \[.+?\]', line)]
    if len(runs) != 1:
        return None
    end = runs[0]
    totals = {}
    for line in reversed(lines[:end]):
        if not line:
            if totals:
                break
            continue
        field = re.fullmatch(r'([\d,]+) (pass|fail|skip|todo|filtered out|expect\(\) calls?)', line)
        if not field:
            break
        name = field[2]
        if name in totals:
            return None
        totals[name] = int(field[1].replace(',', ''))
    if not {'pass', 'fail'} <= totals.keys():
        return None
    ran = int(lines[end].split()[1].replace(',', ''))
    if ran != sum(totals.get(name, 0) for name in ['pass', 'fail', 'todo', 'skip']):
        return None
    return ('bun', totals['pass'], totals['fail'])


def table():
    with (AUDIT / 'files.tsv').open() as stream:
        files = {r['path']: r for r in csv.DictReader(stream, delimiter='\t')
                 if r['snapshot'] == 'baseline'}
    out = io.StringIO()
    writer = csv.writer(out, delimiter='\t', lineterminator='\n')
    writer.writerow(['file_id', 'start_byte', 'end_byte', 'line', 'reported_pass',
                     'reported_fail', 'target', 'target_blob', 'reader', 'artifact_pass',
                     'artifact_fail', 'comparison'])
    counts = Counter()
    for path, row in files.items():
        if row['role'] != 'evidence-document':
            continue
        start = 0
        for number, line in enumerate(read_blob(row['git_blob']).splitlines(keepends=True), 1):
            pairs = list(PAIR.finditer(line))
            references = set()
            if pairs:
                for raw in LINK.findall(line) + LITERAL_PATH.findall(line):
                    destination = unquote(raw.decode())
                    if re.match(r'^([a-z]+:|/)', destination, re.I):
                        references.add(destination)
                    else:
                        relative = posixpath.normpath(posixpath.join(posixpath.dirname(path), destination))
                        if relative in files or destination not in files:
                            references.add(relative)
                        else:
                            references.add(destination)
            for pair in pairs:
                target = next(iter(references)) if len(references) == 1 else ''
                oid = files.get(target, {}).get('git_blob', '')
                observed = parse_receipt(read_blob(oid)) if oid and len(pairs) == 1 else None
                passed, failed = int(pair[1]), int(pair[2])
                if observed:
                    verdict = 'same-counts' if (passed, failed) == observed[1:] else 'different-counts'
                elif not references:
                    verdict = 'no-same-line-reference'
                elif len(pairs) != 1 or len(references) != 1:
                    verdict = 'ambiguous'
                else:
                    verdict = 'unsupported-receipt' if oid else 'outside-baseline'
                counts[verdict] += 1
                writer.writerow([row['file_id'], start + pair.start(), start + pair.end(),
                                 number, passed, failed, target, oid, *(observed or ['', '', '']), verdict])
            start += len(line)
        if start != int(row['bytes']):
            raise ValueError(path)
    return out.getvalue(), counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    rendered, counts = table()
    target = AUDIT / 'linked-outcomes.tsv.gz'
    if args.write:
        target.write_bytes(gzip.compress(rendered.encode(), mtime=0))
    elif gzip.decompress(target.read_bytes()).decode() != rendered:
        raise ValueError('Linked outcome ledger disagrees with pinned Git objects')
    print(dict(counts))


if __name__ == '__main__':
    main()
