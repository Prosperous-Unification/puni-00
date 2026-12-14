import json
import os
from pathlib import Path
from runpy import run_path
import shutil
import sqlite3
import subprocess
from tempfile import TemporaryDirectory
import unittest


here = Path(__file__).resolve().parent
tool = run_path(here / 'receipt-baseline-status.py')


class ReceiptBaselineStatus(unittest.TestCase):
    def test_ranks_exact_frozen_remainder_without_double_counting_receipts(self):
        match = tool['ReceiptMatch']
        rows = [
            match('first', 2, 'rev', 'a.md', 10, 15, 'reviewed', 'previously-pending', (1, 10, 15)),
            match('second', 2, 'rev', 'a.md', 10, 15, 'reviewed', 'previously-pending', (1, 10, 15)),
            match('unmatched', 2, 'rev', 'b.md', 0, 5, 'reviewed', 'unmatched', None),
            match('outside', 2, 'rev', 'b.md', 10, 15, 'reviewed', 'outside-frozen-pending',
                  (2, 10, 15)),
        ]
        with sqlite3.connect(':memory:') as db:
            db.executescript('''
                create table files(id, path, role);
                create table pending(file_id, start_byte, end_byte);
                insert into files values (1, 'a.md', 'design'), (2, 'b.md', 'journal'),
                    (3, 'c.md', 'skill');
                insert into pending values (1, 10, 15), (1, 20, 24),
                    (2, 0, 5), (2, 6, 8);
            ''')
            self.assertEqual(tool['pending_by_path'](db, rows), [
                {'path': 'b.md', 'role': 'journal', 'frozenPendingClaims': 2,
                 'exactLaterMatches': 0, 'remainingClaims': 2, 'remainingFrozenBytes': 7},
                {'path': 'a.md', 'role': 'design', 'frozenPendingClaims': 2,
                 'exactLaterMatches': 1, 'remainingClaims': 1, 'remainingFrozenBytes': 4},
            ])

    def test_moved_band_matches_once_and_duplicate_context_remains_unmatched(self):
        git_variables = subprocess.check_output(['git', 'rev-parse', '--local-env-vars']).decode()
        local_names = set(git_variables.splitlines())
        env = {name: value for name, value in os.environ.items() if name not in local_names}
        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            audit = root / 'experiments/instruction-audit'
            audit.mkdir(parents=True)
            shutil.copyfile(here / 'claim-continuity.py', audit / 'claim-continuity.py')

            def git(*args):
                return subprocess.check_output(
                    ['git', '-C', str(root), *args], env=env,
                ).decode().strip()

            git('init', '--quiet')
            original = 'outside\nfirst context\nsecond context\nclaim café\nright context\nend context\n'
            shifted = 'new line\n' + original
            ambiguous = shifted + original
            file = root / 'verify.md'
            revisions = []
            for text in (original, shifted, ambiguous):
                file.write_text(text)
                git('add', file.name)
                git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
                    '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null',
                    'commit', '-qm', 'receipt fixture')
                revisions.append(git('rev-parse', 'HEAD'))
            baseline, moved, copied = revisions
            (audit / 'inventory-summary.json').write_text(json.dumps({'baseline': baseline}))
            wording = 'claim café'
            old_start = original.encode().index(wording.encode())
            old_end = old_start + len(wording.encode())
            new_start = shifted.encode().index(wording.encode())
            new_end = new_start + len(wording.encode())
            with sqlite3.connect(':memory:') as db:
                db.executescript("""
                    create table files(id, snapshot, path, blob);
                    create table claims(file_id, start_byte, end_byte, first_line, last_line, initial_class);
                    create table pending(file_id, start_byte, end_byte);
                    create table revision_reviews(path, revision, ledger, ledger_line,
                        start_byte, end_byte, first_line, initial_class, disposition, wording);
                """)
                db.execute('insert into files values(1, ?, ?, ?)',
                           ('baseline', file.name, git('rev-parse', baseline + ':' + file.name)))
                db.execute('insert into claims values(1, ?, ?, 4, 4, ?)', (old_start, old_end, 'U'))
                db.execute('insert into pending values(1, ?, ?)', (old_start, old_end))
                for name, revision in (('first', moved), ('also-first', moved), ('duplicate', copied)):
                    db.execute('insert into revision_reviews values(?, ?, ?, 2, ?, ?, 5, ?, ?, ?)',
                               (file.name, revision, name + '-source-receipt-claims.tsv.gz',
                                new_start, new_end, 'U', 'reviewed', wording))
                rows = list(tool['prove_baseline'](db, audit))
                counts = tool['summarize'](rows)
                self.assertEqual(counts, {
                    'receiptRows': 3,
                    'statuses': {'previously-pending': 2, 'unmatched': 1},
                    'uniquePreviouslyPendingClaims': 1,
                })
                self.assertEqual({row.baseline for row in rows if row.status == 'previously-pending'},
                                 {(1, old_start, old_end)})
                db.execute('insert into revision_reviews values(?, ?, ?, 2, ?, ?, 5, ?, ?, ?)',
                           (file.name, moved, 'fixture-design-review-claims.tsv.gz', new_start,
                            new_end, 'U', 'restates-code', wording))
                all_rows = list(tool['prove_baseline'](db, audit, all_ledgers=True))
                self.assertEqual(tool['summarize'](all_rows), {
                    'receiptRows': 4,
                    'statuses': {'previously-pending': 3, 'unmatched': 1},
                    'uniquePreviouslyPendingClaims': 1,
                })
                self.assertEqual(tool['summarize'](list(tool['prove_baseline'](db, audit))), counts)
                db.execute("update revision_reviews set wording='different wording' where revision = ?",
                           (moved,))
                with self.assertRaisesRegex(ValueError, 'Receipt differs from Git'):
                    list(tool['prove_baseline'](db, audit))


if __name__ == '__main__':
    unittest.main()
