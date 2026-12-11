import csv
import gzip
from pathlib import Path
from runpy import run_path
from tempfile import TemporaryDirectory
import unittest

report = run_path(Path(__file__).with_name('active-spec-status.py'))['report']


class ActiveSpecStatus(unittest.TestCase):
    def test_only_exact_identity_or_a_verified_range_has_a_prior_reading(self):
        with TemporaryDirectory() as directory:
            root = Path(directory)
            unchanged = 'openspec/changes/first/specs/work/spec.md'
            moved = 'openspec/changes/second/specs/work/spec.md'
            archived = 'openspec/changes/archive/closed/specs/work/spec.md'
            header = 'file_id\tsnapshot\tpath\tgit_blob\n'
            (root / 'before').mkdir()
            (root / 'after').mkdir()
            (root / 'before/files.tsv').write_text(header +
                f'1\tbaseline\t{unchanged}\tblob1\n2\tbaseline\t{moved}\tblob2\n')
            (root / 'after/files.tsv').write_text(header +
                f'3\tbaseline\t{unchanged}\tblob1\n4\tbaseline\t{moved}\tblob3\n'
                f'5\tbaseline\t{archived}\tblob4\n')
            with gzip.open(root / 'after/claims.tsv.gz', 'wt') as claims:
                claims.write('file_id\tstart_byte\tend_byte\tstart_line\tend_line\tclass\n'
                             '3\t0\t1\t1\t1\tM\n4\t3\t4\t2\t2\tJ\n'
                             '4\t5\t6\t3\t3\tM\n5\t0\t1\t1\t1\tM\n')
            grades = root / 'grades.tsv'
            grades.write_text('path\tfile_id\tstart_byte\tend_byte\tgrade\n' +
                              f'{unchanged}\t1\t0\t1\tqualified\n'
                              f'{moved}\t2\t0\t1\tpartial\n')
            matches = root / 'matches.tsv'
            match_header = ('path\tcurrent_file_id\tnew_start_byte\tnew_end_byte\t'
                            'previous_file_id\told_start_byte\told_end_byte\n')
            matches.write_text(match_header + f'{moved}\t4\t3\t4\t2\t0\t1\n')
            output = root / 'report.tsv'
            counts = report(root / 'before', root / 'after', matches, grades, output)
            self.assertEqual(counts['activeSpecs'], 2)
            self.assertEqual(counts['initialCandidates'], 3)
            with output.open() as stream:
                actual = [(row['historical_grade'], row['match']) for row in
                          csv.DictReader(stream, delimiter='\t')]
            self.assertEqual(actual, [('qualified', 'same-blob'), ('partial', 'unique-context'),
                                      ('no prior grade', 'none')])
            matches.write_text(match_header + f'{moved}\t3\t3\t4\t2\t0\t1\n')
            with self.assertRaisesRegex(ValueError, 'Unexpected claim match'):
                report(root / 'before', root / 'after', matches, grades, root / 'wrong.tsv')


if __name__ == '__main__':
    unittest.main()
