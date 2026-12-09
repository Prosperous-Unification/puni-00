"""Reconcile the archived plan claims with complete, reproducible Git diffs."""

import argparse
import csv
import gzip
import io
import re
import subprocess
from pathlib import Path

AUDIT = Path(__file__).resolve().parent
ROOT = AUDIT.parents[1]
FOLDER = 'docs/superpowers/plans/2026-09-21-batch-6/'
PACKETS = {
    FOLDER + name + '.md' for name in (
        '040-6-d-wiki-registration', '040-6-e-bounded-replay-sweep', '040-6-e2-realtime', '040-6-e3-plan-import',
        '040-6-e4-authentication', '050-7-b-application-runtime-preferences',
        '050-7-c-application-context', '050-7-d-withdrawal-and-page-lifecycle', '050-7-e-page-lifecycle',
    )
}
COMMAND = re.compile(
    rb'^```sh\n(git (?:-c diff\.suppressBlankEmpty=true )?diff --no-color --no-ext-diff --no-renames --abbrev=\d+ '
    rb'([0-9a-f]{40})\^! -- ([\w./-]+(?: [\w./-]+)*))\n```$', re.M,
)
FIXTURE = re.compile(rb'^```sh\ngzip -dc (' + FOLDER.encode() + rb'patches/[a-z0-9-]+\.patch\.gz)\n```$', re.M)
EXCERPT = re.compile(
    rb'^```sh\n(bun docs/superpowers/plans/read-git-diff\.mjs ([0-9a-f]{40}) ([\w./-]+) \d+ (\d+:\d+))\n```$', re.M,
)
INDEX = re.compile(rb'^(index [0-9a-f]{8}\.\.)([0-9a-f]{8})( 100644)$', re.M)


def locate_patches(original, current):
    for match in COMMAND.finditer(current):
        patch = subprocess.check_output(match[1].decode().split(), cwd=ROOT)
        owner = (match[2] + b'^! -- ' + match[3]).decode()
        yield patch, patch, owner, 'Verbatim part of the committed Git diff.'
    for match in EXCERPT.finditer(current):
        patch = subprocess.check_output(match[1].decode().split(), cwd=ROOT)
        owner = (match[2] + b'^! -- ' + match[3] + b' lines ' + match[4]).decode()
        yield patch, patch, owner, 'Verbatim excerpt of the committed Git diff.'
    originals = re.findall(rb'^```diff\n((?:diff --git |--- a/).*?)^```$', original, re.M | re.S)
    for match in FIXTURE.finditer(current):
        owner = match[1].decode()
        patch = gzip.decompress((ROOT / owner).read_bytes())
        matches = [old for old in originals if INDEX.sub(rb'\1POSTIMAGE\3', old) == INDEX.sub(rb'\1POSTIMAGE\3', patch)]
        if len(matches) != 1:
            raise ValueError('Expected one original patch with the same source edits: ' + owner)
        yield matches[0], patch, owner, 'Verbatim part of a proposed patch now exercised on its historical preimage.'


def patch_lines():
    plans = {}
    with (AUDIT / 'files.tsv').open() as inventory:
        for row in csv.DictReader(inventory, delimiter='\t'):
            path = row['path']
            if path not in PACKETS or row['snapshot'] != 'baseline':
                continue
            original = subprocess.check_output(['git', 'cat-file', 'blob', row['git_blob']], cwd=ROOT)
            ranges = {}
            plans[row['file_id']] = ranges
            for old, patch, owner, reading in locate_patches(original, (ROOT / path).read_bytes()):
                fence = b'```diff\n' + old + b'```\n'
                if original.count(fence) != 1:
                    raise ValueError(f'{path}: expected one complete original patch for {owner}')
                start = original.index(fence) + len(b'```diff\n')
                first_line = original.count(b'\n', 0, start) + 1
                for number, (before, after) in enumerate(zip(old.splitlines(), patch.splitlines(), strict=True), first_line):
                    if number in ranges:
                        raise ValueError(f'Overlapping diffs in {path}')
                    if before == after:
                        ranges[number] = owner, reading, 'R'
                    else:
                        target = INDEX.fullmatch(after)[2].decode()
                        ranges[number] = owner, 'Historical target blob ID was incorrect. Applying the patch produces ' + target + '.', 'H'
    if len(plans) != len(PACKETS):
        raise ValueError('Missing plan in the original file inventory')
    return plans


def ledger():
    plans = patch_lines()
    stream = io.StringIO()
    writer = csv.writer(stream, delimiter='\t', lineterminator='\n')
    writer.writerow('file_id start_byte end_byte first_line last_line coverage owner reading class initial_class'.split())
    with gzip.open(AUDIT / 'claims.tsv.gz', 'rt') as claims:
        for claim in csv.DictReader(claims, delimiter='\t'):
            file_id = claim['file_id']
            if file_id not in plans:
                continue
            first, last = int(claim['start_line']), int(claim['end_line'])
            owners = {plans[file_id].get(line) for line in range(first, last + 1)}
            if None not in owners and len(owners) == 1:
                writer.writerow([
                    file_id, claim['start_byte'], claim['end_byte'], first, last, 'qualified',
                    *owners.pop(), claim['class'],
                ])
    return stream.getvalue().encode()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument('--verify', action='store_true')
    mode.add_argument('--write', action='store_true')
    args = parser.parse_args()
    content = ledger()
    target = AUDIT / 'plan-git-diff-claims.tsv.gz'
    if args.write:
        target.write_bytes(gzip.compress(content, mtime=0))
    elif gzip.decompress(target.read_bytes()) != content:
        raise ValueError('Historical Git diff claim readings differ')
    print(content.count(b'\n') - 1, 'original spans in committed diffs or replayed patch fixtures')
