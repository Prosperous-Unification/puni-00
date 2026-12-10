"""Verify blind sample decisions and regenerate their range-level and stratum summaries."""
import argparse
import csv
import gzip
import hashlib
import io
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
HASHES = [
    '01e94d3b7ed6181b5aa6412e15c547cd1be702ab4305158116c2d6d06d58a8a3',
    '731dcf73ce912f58cbf747c2fb6b3b2630938e1b07b3ff2154027c0df9fc623d',
    '30c1238766f04394a5ccfb00306a2e76d337ba56af48cc94eb03543612864e39',
]
POPULATION = {'change-document': 68947, 'document': 33620, 'evidence-document': 128985,
              'plan-or-design': 48438, 'text-record': 19214}


def rows(body):
    return list(csv.DictReader(io.StringIO(body.decode()), delimiter='\t'))


def indexed(records):
    by_key = {r['key']: r for r in records}
    if len(by_key) != len(records):
        raise ValueError('Duplicate range')
    return by_key


def render(table):
    out = io.StringIO()
    csv.writer(out, delimiter='\t', lineterminator='\n').writerows(table)
    return out.getvalue().encode()


def output(name, body, write):
    file = HERE / name
    if write:
        file.write_bytes(gzip.compress(body, mtime=0) if name.endswith('.gz') else body)
    saved = file.read_bytes()
    if (gzip.decompress(saved) if name.endswith('.gz') else saved) != body:
        raise ValueError(f'Derived file differs: {name}')


def main(write):
    roster = rows((HERE / 'pending-sample.tsv').read_bytes())
    adjudicated = indexed(rows((HERE / 'pending-sample-adjudications.tsv').read_bytes()))
    reviewers = {}
    for i, digest in enumerate(HASHES, 1):
        body = gzip.decompress((HERE / f'pending-sample-review-{i}.tsv.gz').read_bytes())
        if hashlib.sha256(body).hexdigest() != digest:
            raise ValueError(f'Reviewer {i} receipt changed')
        verdicts = indexed(rows(body))
        assigned = {r['key'] for r in roster if str(i) in (r['primary'], r['secondary'])}
        if len(assigned) != 40 or set(verdicts) != assigned:
            raise ValueError(f'Reviewer {i} has missing or unexpected assignments')
        reviewers[str(i)] = verdicts
    classes = ('R', 'M', 'J', 'H', 'X', 'U')
    readings = [['key', 'class', 'grade', 'role', 'primary', 'secondary', 'owner', 'rationale']]
    decisions = set()
    agreements = 0
    overlaps = 0
    counts = Counter()
    for r in roster:
        key = r['key']
        primary = reviewers[r['primary']][key]
        final = primary
        if r['secondary']:
            overlaps += 1
            secondary = reviewers[r['secondary']][key]
            agreements += primary['class'] == secondary['class']
            if (primary['class'], primary['grade']) != (secondary['class'], secondary['grade']):
                decisions.add(key)
                final = adjudicated[key]
        label, grade = final['class'], final['grade']
        if label not in classes or grade not in ('partial', 'whole'):
            raise ValueError(f'Unknown verdict at {key}')
        counts[r['role'], label if grade == 'whole' else 'partial'] += 1
        readings.append([key, label, grade, r['role'], r['primary'], r['secondary'],
                         primary['owner'], final['reason']])
    if decisions != set(adjudicated) or (len(roster), overlaps, agreements) != (90, 30, 24):
        raise ValueError('Overlap or adjudication differs from sealed reports')
    fields = (*classes, 'partial')
    summary = [['stratum', 'population', 'sample', *fields]]
    estimates = Counter()
    for role, population in POPULATION.items():
        values = [counts[role, field] for field in fields]
        if sum(values) != 18:
            raise ValueError(f'Unexpected stratum size: {role}')
        summary.append([role, population, 18, *values])
        for field, count in zip(fields, values):
            estimates[field] += (population / sum(POPULATION.values())) * (count / 18)
    output('pending-sample-readings.tsv.gz', render(readings), write)
    output('pending-sample-summary.tsv', render(summary), write)
    print('24/30 primary-class agreements; 11 class or grade adjudications.')
    print('Population-weighted percentage of ranges, conditional on the frozen frame:')
    print(', '.join(f'{name} {100*estimates[name]:.2f}%' for name in fields))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    main(parser.parse_args().write)
