"""Draw or check the registered 90-range sample from the frozen coverage output."""
import argparse
import csv
import gzip
import hashlib
import io
import json
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROSTER = HERE / 'pending-sample.tsv'
SETTING = json.loads((HERE / 'pending-sample-registration.json').read_text())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('frame', type=Path, nargs='?')
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    frozen = HERE / 'pending-sample-frame.bits.gz'
    expected = '670da0a937b93bdb4a2f893ef39ad0410bf25a6a1fc1be92a151109c6f89b841'
    if args.frame:
        raw = args.frame.read_bytes()
        if hashlib.sha256(raw).hexdigest() != expected:
            raise ValueError('Unexpected membership frame')
        keys = {tuple(line.split('\t')[1:4]) for line in raw.decode().splitlines()}
    else:
        keys = None
    bitmap = bytearray(50_001) if args.write and keys is not None else gzip.decompress(frozen.read_bytes())
    with (HERE / 'files.tsv').open() as stream:
        files = {r['file_id']: r for r in csv.DictReader(stream, delimiter='\t')}
    restored = io.StringIO()
    writer = csv.writer(restored, delimiter='\t', lineterminator='\n')
    index = 0
    with gzip.open(HERE / 'claims.tsv.gz', 'rt') as stream:
        for claim in csv.DictReader(stream, delimiter='\t'):
            file = files[claim['file_id']]
            if claim['class'] != 'U' or file['snapshot'] != 'baseline':
                continue
            key = tuple(claim[k] for k in ('file_id','start_byte','end_byte'))
            byte, bit = divmod(index, 8)
            if isinstance(bitmap, bytearray) and key in keys:
                bitmap[byte] |= 1 << bit
            if bitmap[byte] & (1 << bit):
                writer.writerow((file['role'], *key, claim['start_line'], claim['end_line'], file['path']))
            index += 1
    raw = restored.getvalue().encode()
    if index != 400_003 or hashlib.sha256(raw).hexdigest() != expected:
        raise ValueError('Membership bitmap and baseline ranges do not reconstruct the registered frame')
    if args.write and isinstance(bitmap, bytearray):
        frozen.write_bytes(gzip.compress(bytes(bitmap), mtime=0))
    frame = defaultdict(list)
    for role, fid, low, high, first, last, path in csv.reader(io.StringIO(raw.decode()), delimiter='\t'):
        key = f'{fid}:{low}-{high}'
        order = hashlib.sha256(f'{SETTING["seed"]}\t{key}'.encode()).hexdigest()
        frame[role].append((order, key, fid, low, high, first, last, path))
    if sorted(map(len, frame.values())) != [19214, 33620, 48438, 68947, 128985]:
        raise ValueError('The five strata differ from the registered population')
    output = io.StringIO()
    writer = csv.writer(output, delimiter='\t', lineterminator='\n')
    writer.writerow(('role', 'rank', 'primary', 'secondary', 'order_sha256', 'key', 'file_id', 'start_byte',
                     'end_byte', 'start_line', 'end_line', 'path'))
    for role, cohort in sorted(frame.items()):
        for i, row in enumerate(sorted(cohort)[:18]):
            writer.writerow((role, i + 1, i % 3 + 1, (i - 1) % 3 + 1 if i < 6 else '', *row))
    body = output.getvalue()
    if args.write:
        ROSTER.write_text(body)
    if ROSTER.read_text() != body:
        raise ValueError('Draw differs from the published sample')
    print('Frame SHA-256:', hashlib.sha256(raw).hexdigest())
    print('Roster SHA-256:', hashlib.sha256(body.encode()).hexdigest())


if __name__ == '__main__':
    main()
