"""Project historical readings onto verified unchanged active specification ranges."""

import argparse
from collections import Counter
import csv
import gzip
import json
from pathlib import Path
import re
from runpy import run_path
from tempfile import TemporaryDirectory

ACTIVE_SPEC = re.compile(r'openspec/changes/(?!archive/)[^/]+/specs/(?:[^/]+/)+spec\.md')
GRADES = {'indexed', 'partial', 'proposed-oracle', 'qualified'}


def tsv(path):
    with path.open() as stream:
        yield from csv.DictReader(stream, delimiter='\t')


def active_files(root):
    return {row['path']: row for row in tsv(root / 'files.tsv')
            if row['snapshot'] == 'baseline' and ACTIVE_SPEC.fullmatch(row['path'])}


def historical_grades(source, baseline):
    result = {}
    for row in tsv(source):
        file = baseline.get(row['path'])
        key = row['file_id'], row['start_byte'], row['end_byte']
        if not file or file['file_id'] != key[0] or row['grade'] not in GRADES or key in result:
            raise ValueError(f'Unexpected historical grade for {row["path"]}:{key}')
        result[key] = row['grade']
    return result


def moved_ranges(source, baseline, revised):
    result = {}
    for row in tsv(source):
        path = row['path']
        if path not in baseline or path not in revised:
            continue
        key = row['current_file_id'], row['new_start_byte'], row['new_end_byte']
        old = row['previous_file_id'], row['old_start_byte'], row['old_end_byte']
        if revised[path]['file_id'] != key[0] or baseline[path]['file_id'] != old[0] or key in result:
            raise ValueError(f'Unexpected claim match for {path}:{key}')
        result[key] = old
    return result


def report(before, after, matches, grades, output):
    baseline, revised = active_files(before), active_files(after)
    by_id = {file['file_id']: file for file in revised.values()}
    prior = historical_grades(grades, baseline)
    moved = moved_ranges(matches, baseline, revised)
    totals = Counter()
    with gzip.open(after / 'claims.tsv.gz', 'rt') as stream, output.open('x') as report_file:
        writer = csv.writer(report_file, delimiter='\t', lineterminator='\n')
        writer.writerow(['path', 'start_byte', 'end_byte', 'start_line', 'end_line',
                         'initial_class', 'historical_grade', 'match'])
        for claim in csv.DictReader(stream, delimiter='\t'):
            new = by_id.get(claim['file_id'])
            label = claim['class']
            if new is None or label not in ('M', 'J'):
                continue
            path = new['path']
            old = baseline.get(path)
            bounds = claim['start_byte'], claim['end_byte']
            if old is not None and old['git_blob'] == new['git_blob']:
                method, key = 'same-blob', (old['file_id'], *bounds)
            else:
                key = moved.get((new['file_id'], *bounds))
                method = 'unique-context' if key else 'none'
            grade = prior.get(key, 'no prior grade')
            totals[grade] += 1
            writer.writerow([path, *bounds, claim['start_line'], claim['end_line'], label, grade, method])
    return {'activeSpecs': len(revised), 'initialCandidates': totals.total(), 'historicalGrades': totals}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ('before', 'after', 'grades', 'output'):
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    map_inventories = run_path(Path(__file__).with_name('claim-continuity.py'))['map_inventories']
    with TemporaryDirectory() as temporary:
        matches = Path(temporary) / 'continuity.tsv'
        map_inventories(args.before, args.after, matches)
        print(json.dumps(report(matches=matches, **vars(args)), sort_keys=True))
