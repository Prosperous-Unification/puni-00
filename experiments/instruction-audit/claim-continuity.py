"""Locate identical reviewed wording between two pinned inventory directories."""

import argparse
from collections import Counter, defaultdict
import csv
from difflib import SequenceMatcher
import gzip
import json
from pathlib import Path
import subprocess

NON_GOVERNANCE = {'alias', 'other', 'log', 'plain-text', 'text-record'}


def files(inventory):
    with (inventory / 'files.tsv').open() as stream:
        return {row['path']: row for row in csv.DictReader(stream, delimiter='\t')
                if row['snapshot'] == 'baseline' and row['role'] not in NON_GOVERNANCE
                and not row['path'].startswith('experiments/instruction-audit/')}


def verify_tree(inventory, inventory_files):
    summary = json.loads((inventory / 'inventory-summary.json').read_text())
    revision = summary['baseline']
    if not isinstance(revision, str) or len(revision) != 40 or any(c not in '0123456789abcdef' for c in revision):
        raise ValueError(f'Invalid inventory revision in {inventory}')
    tree = {}
    for raw in subprocess.check_output(['git', '--no-replace-objects', 'ls-tree', '-rlz', revision]).split(b'\0'):
        if not raw:
            continue
        header, path = raw.split(b'\t', 1)
        tree[path.decode('utf-8')] = header.split()
    for path, file in inventory_files.items():
        expected = [file['git_mode'].encode(), b'blob', file['git_blob'].encode(), file['bytes'].encode()]
        if tree.get(path) != expected:
            raise ValueError(f'Inventory identity differs from {revision}:{path}')
    return revision


def claims(inventory, file_ids):
    by_file = defaultdict(dict)
    with gzip.open(inventory / 'claims.tsv.gz', 'rt') as stream:
        for row in csv.DictReader(stream, delimiter='\t'):
            key = row['file_id']
            if key in file_ids:
                bounds = int(row['start_byte']), int(row['end_byte'])
                if bounds in by_file[key]:
                    raise ValueError(f'Duplicate inventory range {key}:{bounds}')
                by_file[key][bounds] = int(row['start_line']) - 1, int(row['end_line']), row['class']
    return by_file


def blob(git, file):
    oid = file['git_blob'].encode('ascii')
    git.stdin.write(oid + b'\n')
    git.stdin.flush()
    if git.stdout.readline().split() != [oid, b'blob', file['bytes'].encode()]:
        raise ValueError(f"Git blob identity or size differs for {file['path']}")
    length = int(file['bytes'])
    data = git.stdout.read(length)
    if len(data) != length or git.stdout.read(1) != b'\n':
        raise ValueError(f"Truncated blob for {file['path']}")
    return data


def lines_and_offsets(data):
    lines = data.split(b'\n')
    positions = [0]
    for line in lines:
        positions.append(min(len(data), positions[-1] + len(line) + 1))
    return lines, positions


def uniquely_at(data, fragment, offset):
    return data.find(fragment) == offset and data.find(fragment, offset + 1) == -1


def check_claim_bounds(bounds, low, high, offsets):
    start, end = bounds
    if (not 0 <= low < high < len(offsets) or not start < end
            or not offsets[low] <= start < offsets[low + 1]
            or not offsets[high - 1] <= end - 1 < offsets[high]):
        raise ValueError(f'Claim range {bounds} does not fit its recorded lines {low + 1}-{high}')


def align(original, proposed, old_claims, new_claims):
    """Accept whole ranges bracketed by two unchanged lines on either side when available."""
    old_lines, old_positions = lines_and_offsets(original)
    new_lines, new_positions = lines_and_offsets(proposed)
    for bounds, (low, high, _) in old_claims.items():
        check_claim_bounds(bounds, low, high, old_positions)
    for bounds, (low, high, _) in new_claims.items():
        check_claim_bounds(bounds, low, high, new_positions)
    blocks = iter(SequenceMatcher(None, old_lines, new_lines).get_matching_blocks())
    old_line, new_line, length = next(blocks)
    for (start, end), (first, last, previous_label) in sorted(old_claims.items()):
        while length and first >= old_line + length:
            old_line, new_line, length = next(blocks)
        if not length:
            return
        lower, upper = max(0, first - 2), min(len(old_lines), last + 2)
        if lower < old_line or upper > old_line + length:
            continue
        delta = new_positions[new_line] - old_positions[old_line]
        new_range = (start + delta, end + delta)
        if new_range not in new_claims:
            continue
        origin = old_positions[lower]
        context = original[origin:old_positions[upper]]
        if uniquely_at(original, context, origin) and uniquely_at(proposed, context, origin + delta):
            yield (start, end, *new_range, previous_label, new_claims[new_range][2])


def map_inventories(before, after, output):
    old_files, new_files = files(before), files(after)
    revisions = {'before': verify_tree(before, old_files), 'after': verify_tree(after, new_files)}
    changed = sorted(path for path in old_files.keys() & new_files.keys()
                     if old_files[path]['git_blob'] != new_files[path]['git_blob'])
    previous = claims(before, {old_files[path]['file_id'] for path in changed})
    current = claims(after, {new_files[path]['file_id'] for path in changed})
    counts = Counter()
    with subprocess.Popen(['git', '--no-replace-objects', 'cat-file', '--batch'], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE) as git, output.open('x', newline='') as stream:
        writer = csv.writer(stream, delimiter='\t', lineterminator='\n')
        writer.writerow(['path', 'previous_file_id', 'old_start_byte', 'old_end_byte',
                         'current_file_id', 'new_start_byte', 'new_end_byte',
                         'old_initial_class', 'new_initial_class'])
        for path in changed:
            old_file, new_file = old_files[path], new_files[path]
            old_key, new_key = old_file['file_id'], new_file['file_id']
            counts['previousRanges'] += len(previous[old_key])
            counts['currentRanges'] += len(current[new_key])
            for low, high, start, end, before_class, after_class in align(
                    blob(git, old_file), blob(git, new_file), previous[old_key], current[new_key]):
                writer.writerow([path, old_key, low, high, new_key, start, end,
                                 before_class, after_class])
                counts['uniqueContextMatches'] += 1
                counts['changedInitialClasses'] += before_class != after_class
        git.stdin.close()
        if git.wait():
            raise ValueError('Git stopped while reading inventory blobs')
    return {**revisions, 'changedPaths': len(changed), **counts}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('before', type=Path)
    parser.add_argument('after', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    print(json.dumps(map_inventories(args.before, args.after, args.output), sort_keys=True))
