from pathlib import Path
from runpy import run_path
import unittest

align = run_path(Path(__file__).with_name('claim-continuity.py'))['align']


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


if __name__ == '__main__':
    unittest.main()
