"""Join source receipt reviews to frozen claims using exact Git wording and context."""

import argparse
from bisect import bisect_right
from collections import Counter
from itertools import groupby
import json
import os
from pathlib import Path
from runpy import run_path
import sqlite3
import subprocess
import sys
from typing import NamedTuple


class ReceiptMatch(NamedTuple):
    ledger: str
    ledger_line: int
    revision: str
    path: str
    start: int
    end: int
    disposition: str
    status: str
    baseline: tuple[int, int, int] | None


def prove_baseline(db, audit, *, all_ledgers=False):
    baseline = json.loads((audit / 'inventory-summary.json').read_text())['baseline']
    continuity = run_path(audit / 'claim-continuity.py')
    align, offsets = continuity['align'], continuity['lines_and_offsets']
    pending = set(db.execute('select file_id, start_byte, end_byte from pending'))
    git_variables = subprocess.check_output(['git', 'rev-parse', '--local-env-vars']).decode()
    local_names = set(git_variables.splitlines())
    env = {name: value for name, value in os.environ.items() if name not in local_names}

    def git(*args):
        return subprocess.check_output(
            ['git', '--no-replace-objects', '-C', str(audit.parent.parent), *args], env=env
        )

    rows = db.execute(
        '''select path, revision, ledger, ledger_line, start_byte, end_byte, first_line,
                  initial_class, disposition, wording
           from revision_reviews where ? or ledger like '%-source-receipt-claims.tsv.gz'
           order by path, revision, start_byte, ledger, ledger_line''',
        (all_ledgers,),
    )
    for (path, revision), group in groupby(rows, key=lambda row: row[:2]):
        receipt = list(group)
        source = git('cat-file', 'blob', revision + ':' + path)
        _, lines = offsets(source)
        revised = {}
        for _, _, ledger, row, start, end, first, label, _, wording in receipt:
            if (not 0 <= start < end <= len(source) or bisect_right(lines, start) != first
                    or source[start:end].decode('utf-8') != wording):
                raise ValueError(f'Receipt differs from Git at {ledger}:{row}')
            revised[start, end] = first - 1, bisect_right(lines, end - 1), label
        original = db.execute(
            'select id, blob from files where snapshot = ? and path = ?', ('baseline', path)
        ).fetchone()
        matches = {}
        if original is not None:
            file_id, oid = original
            if git('rev-parse', baseline + ':' + path).decode().strip() != oid:
                raise ValueError(f'Baseline file differs from Git at {path}')
            frozen = git('cat-file', 'blob', oid)
            claims = {
                (start, end): (first - 1, last, label) for start, end, first, last, label in
                db.execute('''select start_byte, end_byte, first_line, last_line, initial_class
                              from claims where file_id = ?''', (file_id,))
            }
            if source == frozen:
                matches = {bounds: (file_id, *bounds) for bounds in revised.keys() & claims.keys()}
            else:
                matches = {
                    (start, end): (file_id, before, after)
                    for before, after, start, end, *_ in align(frozen, source, claims, revised)
                }
        for _, _, ledger, row, start, end, _, _, disposition, _ in receipt:
            position = matches.get((start, end))
            status = 'unmatched'
            if position is not None:
                status = 'previously-pending' if position in pending else 'outside-frozen-pending'
            yield ReceiptMatch(ledger, row, revision, path, start, end, disposition, status, position)


def summarize(rows):
    coverage = Counter(row.status for row in rows)
    unique_pending = {row.baseline for row in rows if row.status == 'previously-pending'}
    return {'receiptRows': len(rows), 'statuses': coverage,
            'uniquePreviouslyPendingClaims': len(unique_pending)}


def pending_by_path(db, rows):
    matched = {row.baseline for row in rows if row.status == 'previously-pending'}
    by_path = {}
    for file_id, start, end, path, role in db.execute(
        'select p.file_id, p.start_byte, p.end_byte, f.path, f.role '
        'from pending p join files f on f.id = p.file_id'
    ):
        item = by_path.setdefault(path, {
            'path': path,
            'role': role,
            'frozenPendingClaims': 0,
            'exactLaterMatches': 0,
            'remainingClaims': 0,
            'remainingFrozenBytes': 0,
        })
        item['frozenPendingClaims'] += 1
        if (file_id, start, end) in matched:
            item['exactLaterMatches'] += 1
        else:
            item['remainingClaims'] += 1
            item['remainingFrozenBytes'] += end - start
    return sorted(by_path.values(), key=lambda item: (
        -item['remainingClaims'], -item['remainingFrozenBytes'], item['path']
    ))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('database', type=Path)
    output = parser.add_mutually_exclusive_group()
    output.add_argument('--summary', action='store_true')
    output.add_argument('--pending-by-path', action='store_true',
                        help='rank frozen pending claims after exact matches from all later ledgers')
    parser.add_argument('--all-ledgers', action='store_true',
                        help='include all exact later-review ledgers')
    args = parser.parse_args()
    database = args.database.resolve().as_uri() + '?mode=ro'
    audit = Path(__file__).resolve().parent
    with sqlite3.connect(database, uri=True) as connection:
        rows = list(prove_baseline(
            connection, audit, all_ledgers=args.all_ledgers or args.pending_by_path
        ))
        if args.pending_by_path:
            print(json.dumps(pending_by_path(connection, rows), sort_keys=True))
            return
        pending = connection.execute('select count(*) from pending').fetchone()[0]
    if args.summary:
        counts = summarize(rows)
        if args.all_ledgers:
            counts['frozenPendingClaims'] = pending
            counts['frozenPendingWithoutExactLaterMatch'] = (
                pending - counts['uniquePreviouslyPendingClaims']
            )
        print(json.dumps(counts, sort_keys=True))
        return
    print('ledger\tledger_line\tsource_revision\tpath\tstart_byte\tend_byte\tdisposition'
          '\tmatch\tbaseline_file_id\tbaseline_start_byte\tbaseline_end_byte')
    for *fields, position in rows:
        print(*fields, *(position or ('', '', '')), sep='\t', file=sys.stdout)


if __name__ == '__main__':
    main()
