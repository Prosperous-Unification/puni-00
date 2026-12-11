import csv
from pathlib import Path
from runpy import run_path
import subprocess
from tempfile import TemporaryDirectory
import unittest

script = Path(__file__).with_name('claim-continuity.py').resolve()
align = run_path(script)['align']


class ClaimContinuity(unittest.TestCase):
    def test_moved_range_requires_unique_identical_context(self):
        sentence = 'keep évidence'.encode()
        source = b'outside\nprefix\ncontext\n' + sentence + b'\nfollow\ncontinued\n'
        prefix = b'inserted\n'
        current = prefix + source
        start = source.index(sentence)
        end = start + len(sentence)
        shifted = start + len(prefix)
        shifted_end = end + len(prefix)
        old = {(start, end): (3, 4, 'M')}
        new = {(shifted, shifted_end): (4, 5, 'R')}
        self.assertEqual(list(align(source, current, old, new)), [
            (start, end, shifted, shifted_end, 'M', 'R'),
        ])
        self.assertEqual(list(align(source, current + source, old, new)), [])
        self.assertEqual(list(align(source, current.replace(b'follow', b'change'), old, new)), [])
        self.assertEqual(list(align(source, current.replace(b'keep', b'omit'), old, new)), [])
        self.assertEqual(list(align(source, current, old, {(shifted, shifted_end - 1): (4, 5, 'R')})), [])
        with self.assertRaisesRegex(ValueError, 'does not fit its recorded lines'):
            list(align(source, current, old, {(shifted, shifted_end): (3, 5, 'R')}))


    def test_mapping_uses_original_git_objects_with_an_active_replacement(self):
        with TemporaryDirectory() as scratch:
            root = Path(scratch)

            def git(*args, input=None):
                return subprocess.check_output(['git', *args], cwd=root, input=input).strip()

            git('init', '--quiet')
            original = b'The WBS importer MUST refuse an empty record.\n\nContext one.\nContext two.\nContext three.\n'
            replaced = original.replace(b'empty', b'valid')
            path = root / 'AGENTS.md'
            common_args = ('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
                           '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null')
            revisions = []
            for body in (original, original + b'\n\nTrailing line.\n'):
                path.write_bytes(body)
                git('add', 'AGENTS.md')
                git(*common_args, 'commit', '-qm', 'audit fixture')
                revisions.append(git('rev-parse', 'HEAD').decode())
            original_blob = git('rev-parse', revisions[0] + ':AGENTS.md').decode()
            replacement_blob = git('hash-object', '-w', '--stdin', input=replaced).decode()
            git('replace', original_blob, replacement_blob)
            self.assertEqual(git('cat-file', 'blob', original_blob), replaced.rstrip())

            for folder, revision in zip(('before', 'after'), revisions):
                subprocess.run(['bun',
                                str(script.with_name('inventory.mjs')), folder,
                                '--revision=' + revision], cwd=root, check=True,
                               stdout=subprocess.DEVNULL)

            output = root / 'matches.tsv'
            subprocess.run(['python3', str(script), 'before', 'after', str(output)],
                           cwd=root, check=True, stdout=subprocess.DEVNULL)
            with output.open() as stream:
                rows = list(csv.DictReader(stream, delimiter='\t'))
            original_claim = str(len(original.splitlines()[0]))
            self.assertTrue(any(row['path'] == 'AGENTS.md' and row['old_start_byte'] == '0'
                                and row['old_end_byte'] == original_claim
                                and row['new_start_byte'] == '0'
                                and row['new_end_byte'] == original_claim for row in rows))


if __name__ == '__main__':
    unittest.main()
