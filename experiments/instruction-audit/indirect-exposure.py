"""Compare baseline Markdown blocks to content delivered through a different trial path."""
import argparse
import csv
import gzip
import hashlib
import io
import json
import re
import subprocess
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent


def packed(name):
    return json.loads(gzip.decompress((HERE / name).read_bytes()))


def blocks(text):
    for match in re.finditer(r'(?m)^(?:[^\n]*\S[^\n]*(?:\n|$))+', text):
        body = ' '.join(match[0].split())
        if len(body.encode()) >= 100 and len(body.split()) >= 12:
            yield match.start(), body


def exposure():
    observed = defaultdict(set)
    checker = packed('skill-links-trial/exposure.json.gz')
    calendar = packed('portable-exposure.json.gz')
    retained, = (s['sessions'] for s in calendar['studies'] if s['name'] == 'strict')
    def remember(task, arm, session, kind, path, text):
        for _, block in blocks(text):
            observed[block].add((task, arm, session, kind, path))
    def injected(task, arm, session):
        for r in checker['injections'][arm]:
            if hashlib.sha256(r['text'].encode()).hexdigest() != r['sha256']:
                raise ValueError('Injection mismatch')
            remember(task, arm, session, 'injected', r['path'], r['text'])
    for s in calendar['sessions']:
        session = s['rawTranscriptSha256']
        if session not in retained:
            continue
        arm = s['metadata']['arm']
        source = [(r['path'], r['sha256']) for r in s['metadata']['injected']]
        if source != [(r['path'], r['sha256']) for r in checker['injections'][arm]]:
            raise ValueError('Task injection mismatch')
        injected('calendar', arm, session)
        for event in s['events']:
            r = event.get('tool_use_result', {})
            if r.get('type') == 'text':
                f = r['file']
                remember('calendar', arm, session, 'read', f['filePath'], f['content'])
    for s in checker['sessions']:
        session, arm = s['recordHash'], s['arm']
        injected('checker', arm, session)
        for o in s['observations']:
            if o['status'] != 'opened':
                continue
            text = '\n'.join(line.split('\t', 1)[1] for line in o['numbered'].split('\n'))
            if hashlib.sha256(text.encode()).hexdigest() != o['contentHash']:
                raise ValueError('Read content mismatch')
            remember('checker', arm, session, 'read', o['path'], text)
    return observed


def main(write):
    seen = exposure()
    with (HERE / 'files.tsv').open() as f:
        docs = [r for r in csv.DictReader(f, delimiter='\t')
                if r['snapshot'] == 'baseline' and r['path'].endswith('.md')]
    with gzip.open(HERE / 'cross-task-reads.tsv.gz', 'rt') as f:
        reads = {r['path']: r for r in csv.DictReader(f, delimiter='\t')}
    table = io.StringIO()
    out = csv.writer(table, delimiter='\t', lineterminator='\n')
    out.writerow(('baseline_path', 'line', 'normalized_sha256', 'normalized_bytes',
                  'task', 'arm', 'session', 'from', 'delivered_path'))
    paths, never, pairs = set(), set(), Counter()
    with subprocess.Popen(['git', 'cat-file', '--batch'], cwd=REPO,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as git:
        for r in docs:
            git.stdin.write((r['git_blob'] + '\n').encode())
            git.stdin.flush()
            oid, kind, length = git.stdout.readline().decode().strip().split()
            if (oid, kind, length) != (r['git_blob'], 'blob', r['bytes']):
                raise ValueError('Baseline object mismatch')
            text = git.stdout.read(int(length)).decode()
            if git.stdout.read(1) != b'\n':
                raise ValueError('Invalid Git object boundary')
            path = r['path']
            for offset, block in blocks(text):
                witnesses = seen.get(block)
                if not witnesses:
                    continue
                for task, arm, session, kind, other in sorted(witnesses):
                    if path == other:
                        continue
                    paths.add(path)
                    if reads[path]['readers_all_arms_both_tasks'] == '0':
                        never.add(path)
                    pairs[task, arm, kind] += 1
                    out.writerow((path, 1 + text.count('\n', 0, offset),
                                  hashlib.sha256(block.encode()).hexdigest(), len(block.encode()),
                                  task, arm, session, kind, other))
        git.stdin.close()
        if git.wait() != 0:
            raise ValueError('Git object reader failed')
    result = table.getvalue().encode()
    dest = HERE / 'indirect-exposure.tsv.gz'
    if write:
        dest.write_bytes(gzip.compress(result, mtime=0))
    if gzip.decompress(dest.read_bytes()) != result:
        raise ValueError('Cross-path evidence differs')
    print(f'{len(paths)} paths shared at least one block with a different delivered path; '
          f'{len(never)} of them were never explicitly opened.')
    print(f'{sum(int(r["bytes"]) for r in docs if reads[r["path"]]["readers_all_arms_both_tasks"]=="0")}'
          f' of {sum(int(r["bytes"]) for r in docs)} Markdown bytes belonged to never-opened files.')
    print(sorted(pairs.items()))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    main(parser.parse_args().write)
