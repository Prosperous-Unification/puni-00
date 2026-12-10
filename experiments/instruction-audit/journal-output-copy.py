"""Reconstruct complete fenced receipt copies and check the single linked replacement."""
import argparse
import csv
import gzip
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import tarfile
import tempfile
from collections import defaultdict
from pathlib import Path

BASE = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1'
AUDIT = Path(__file__).resolve().parent
REPO = AUDIT.parents[1]
CHANGE = 'solver-supervisor-identity-broker'
PACKET = Path('openspec/changes') / CHANGE
JOURNAL = PACKET / 'verify.md'
RECEIPT = PACKET / 'evidence/namespace.log'
SUBSTITUTE = b'The probe exited 0. Its [output](evidence/namespace.log) records both PID views.\n'


def git(*args):
    return subprocess.check_output(['git', *args], cwd=REPO)


def discover(files):
    """Only complete regular receipt files, same change, literal unindented fences."""
    owners = defaultdict(list)
    for row in files:
        if row['git_mode'] == '100644' and re.search(r'\.(?:jsonl?|log|out|txt|stdout)$', row['path']):
            owners[row['git_blob']].append(row['path'])
    hits = []
    for row in files:
        if not re.fullmatch(r'openspec/changes/[^/]+/verify\.md', row['path']):
            continue
        source = git('show', BASE + ':' + row['path'])
        opened = None
        offset = 0
        for line in source.splitlines(keepends=True):
            if opened:
                marker, start = opened
                if re.fullmatch(re.escape(marker[:1]) + b'{' + str(len(marker)).encode() + b',}[ \\t]*\\r?\\n?', line):
                    body = source[start:offset]
                    digest = hashlib.sha1(b'blob ' + str(len(body)).encode() + b'\0' + body).hexdigest()
                    for owner in owners.get(digest, []):
                        if Path(owner).is_relative_to(Path(row['path']).parent) and len(body) >= 55 and body.count(b'\n') >= 2:
                            assert git('show', BASE + ':' + owner) == body
                            hits.append((row['path'], start, offset, owner, digest))
                    opened = None
            else:
                opening = re.fullmatch(rb'(\x60{3,}|~{3,})[\w.+-]*[ \t]*\r?\n', line)
                if opening:
                    opened = opening[1], offset + len(line)
            offset += len(line)
    return hits


def revise(before, receipt):
    window = b'Exit 0; [exact output](evidence/namespace.log):\n\n' + b'\x60' * 3 + b'text\n' + receipt + b'\x60' * 3 + b'\n'
    if before.count(window) != 1:
        raise ValueError('linked log differs from the full fenced body')
    return before.replace(window, SUBSTITUTE)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bun', default=shutil.which('bun'))
    args = parser.parse_args()
    with (AUDIT / 'files.tsv').open() as stream:
        files = [r for r in csv.DictReader(stream, delimiter='\t') if r['snapshot'] == 'baseline']
    hits = discover(files)
    assert hits == [(str(JOURNAL), 11232, 11568, str(RECEIPT), 'd2b08850d020929078e5e31bba35859643529910')]
    before = git('show', BASE + ':' + str(JOURNAL))
    receipt = git('show', BASE + ':' + str(RECEIPT))
    after = revise(before, receipt)
    assert (REPO / JOURNAL).read_bytes() == after and (REPO / RECEIPT).read_bytes() == receipt
    ranges = []
    with gzip.open(AUDIT / 'claims.tsv.gz', 'rt') as stream:
        for claim in csv.DictReader(stream, delimiter='\t'):
            if claim['file_id'] == '15308' and 11232 <= int(claim['start_byte']) < 11568:
                low, high = int(claim['start_byte']), int(claim['end_byte'])
                assert high <= 11568 and before[low:high] == receipt[low-11232:high-11232]
                ranges.append((low, high, claim['class']))
    assert ranges == [(11232,11246,'U'),(11246,11328,'U'),(11328,11446,'U'),(11446,11568,'M')]
    with (AUDIT / 'journal-output-copy.tsv').open() as stream:
        rows = list(csv.reader(stream, delimiter='\t'))
    assert rows[1:] == [[f'15308:{a}-{b}', 'R', 'whole', '15300', str(a-11232), str(b-11232)] for a,b,_ in ranges]
    try:
        revise(before, receipt.replace(b'READY', b'READx', 1))
    except ValueError:
        pass
    else:
        raise AssertionError('mutated receipt accepted')
    with tempfile.TemporaryDirectory(prefix='dated-journal-') as tmp:
        scratch = Path(tmp)
        home, checkout = scratch / 'home', scratch / 'repo'
        home.mkdir()
        checkout.mkdir()
        archive = git('archive', BASE, '--', str(PACKET), 'openspec/schemas', 'openspec/config.yaml')
        with tarfile.open(fileobj=io.BytesIO(archive)) as tar:
            tar.extractall(checkout, filter='data')
        cli = REPO / 'node_modules/@fission-ai/openspec/bin/openspec.js'
        env = {'HOME':str(home), 'PATH':os.defpath, 'OPENSPEC_TELEMETRY':'0'}
        def run(*args_):
            return subprocess.run([args.bun, cli, *args_], env=env, cwd=checkout, capture_output=True)
        assert subprocess.check_output([args.bun,'--version']).strip() == b'1.4.4'
        assert run('--version').stdout.strip() == b'1.14.3'
        def snapshot():
            apply = run('instructions','apply','--change',CHANGE,'--json')
            apply.check_returncode()
            report = json.loads(apply.stdout)
            assert str(checkout / JOURNAL) in report['contextFiles']['verify']
            statuses = []
            for tail in ([],['--strict']):
                validation = run('validate',CHANGE,'--json',*tail)
                statuses.append((validation.returncode, json.loads(validation.stdout)))
            return report, statuses
        original = snapshot()
        (checkout / JOURNAL).write_bytes(after)
        revised = snapshot()
        def without_timestamps(pair):
            report, validations = pair
            return report, [(code,[(i['id'],i['valid'],i['issues']) for i in body['items']],body['summary']) for code, body in validations]
        assert without_timestamps(revised) == without_timestamps(original)
        print(json.dumps({'copy_count':len(hits),'body_bytes':len(receipt),'saved_bytes':len(before)-len(after),
                          'source_spans':ranges,'native_state':revised[0]['state'],'progress':revised[0]['progress'],
                          'validation':[v[0] for v in revised[1]],'one_byte_fault':'refused'}))


if __name__ == '__main__':
    main()
