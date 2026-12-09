"""Verify each extracted listing against its plan and its independently versioned source."""

import argparse
import csv
from collections import defaultdict
import gzip
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BASE = json.loads((HERE / 'protocol.json').read_text())['baseline']
PLANS = ROOT / 'docs/superpowers/plans'
READER = 'python3 docs/superpowers/plans/read-rehearsal.py '
FILTER = b'jq -s -e -f bin/openspec-validation.jq'
INLINE = re.compile(rb"jq[ \t]+-s[ \t]+-e[ \t]+'([^']*)'")
FENCES = re.compile(rb'(?m)^([ \t]*)```(?:bash|sh)\n[\s\S]*?^\1```[ \t]*$')


def git(*args):
    return subprocess.check_output(['git', '-C', ROOT, *args])


def original(path):
    return git('show', BASE + ':' + path)


def inline_checks(document, predicate):
    return [
        command[0] for fence in FENCES.finditer(document)
        for command in INLINE.finditer(fence[0])
        if command[1].split() == predicate.split()
    ]


def restore(path, entries, predicate, archive):
    """Undo only source listings and the shared jq invocation for earlier byte-level replays."""
    baseline = original(path)
    current = (ROOT / path).read_bytes()
    reduced_bootstrap = path == 'openspec/changes/scaffold-tech-setup/plan.md'
    if reduced_bootstrap:
        subprocess.run([sys.executable, HERE / 'scaffold-plan.py'], check=True, stdout=subprocess.PIPE)
    with (HERE / 'versioned-listings.tsv').open() as stream:
        for listing in csv.DictReader(stream, delimiter='\t'):
            if listing['plan'] != path or listing['disposition'] != 'plan-document':
                continue
            pin = listing['revision'] + ':' + listing['owner']
            command = ('```sh\n' + READER + '--document ' + pin + '\n```\n').encode()
            if current.count(command) != 1:
                raise ValueError('Missing versioned listing: ' + pin)
            lines = baseline.splitlines(keepends=True)
            original_fence = b''.join(lines[int(listing['first_line'])-1:int(listing['last_line'])])
            current = current.replace(command, original_fence)
    for entry in entries:
        fence = baseline[int(entry['fence_start']):int(entry['fence_end'])]
        source = baseline[int(entry['source_start']):int(entry['source_end'])]
        pin = entry['owner_commit'] + ':' + entry['owner_path']
        if git('rev-parse', pin).decode().strip() != entry['owner_blob']:
            raise ValueError('Historical path no longer identifies the source: ' + pin)
        owner = git('cat-file', 'blob', entry['owner_blob'])
        if source != owner[int(entry['owner_start']):int(entry['owner_end'])]:
            raise ValueError('Historical source differs: ' + pin)
        if hashlib.sha256(source).hexdigest() != entry['source_sha256'] or source not in fence:
            raise ValueError('Original plan source differs: ' + path)
        member = entry['archive_entry']
        if member:
            replacement = ('```sh\n' + READER + member + '\n```').encode()
            payload = fence.split(b'\n', 1)[1].removesuffix(b'```')
            if archive.read(member) != payload:
                raise ValueError('Archived source differs: ' + member)
        else:
            replacement = entry['current_link'].encode()
            link = re.fullmatch(rb'\[[^\]]+\]\(([^)]+)\)', replacement)
            if not link or (ROOT / path).parent.joinpath(link[1].decode()).read_bytes().strip(b'\r\n') != source:
                raise ValueError('Linked source differs: ' + path)
            if replacement not in current:
                canonical = (ROOT / path).parent.joinpath(link[1].decode()).resolve().relative_to(ROOT)
                destinations = (link[1], b'/' + str(canonical).encode())
                alternatives = b'|'.join(map(re.escape, destinations))
                matches = re.findall(rb'\[[^]\n]+\]\((?:' + alternatives + rb')\)', current)
                if len(matches) == 1:
                    replacement = matches[0]
        if reduced_bootstrap:
            preceding = baseline[:int(entry['fence_start'])]
            headings = re.findall(rb'(?m)^## Task [0-9]+\.[0-9]+: [^\n]+$', preceding)
            if not headings or headings[-1] in current or member:
                raise ValueError('Expected a source link in a completed bootstrap section: ' + pin)
            continue
        if current.count(replacement) != 1:
            raise ValueError('Missing or ambiguous replacement: ' + repr(replacement))
        current = current.replace(replacement, fence)
    if path.startswith('docs/superpowers/plans/'):
        originals = inline_checks(baseline, predicate)
        chunks = current.split(FILTER)
        pinned = f'](https://github.com/Prosperous-Unification/puni-00/blob/{BASE}/{path})'.encode()
        if originals and len(chunks) == 1 and pinned in current:
            if current.count(b'](/bin/openspec-validation.jq)') != 1:
                raise ValueError('Missing shared filter in retired packet: ' + path)
            return current
        if len(originals) != len(chunks) - 1:
            raise ValueError('OpenSpec report check count differs: ' + path)
        current = chunks[0] + b''.join(check + chunk for check, chunk in zip(originals, chunks[1:]))
    return baseline if reduced_bootstrap else current


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('--restore-packet', metavar='PATH')
    options = args.parse_args()
    by_path = defaultdict(list)
    with gzip.open(HERE / 'rehearsal-source-origins.tsv.gz', 'rt', newline='') as stream:
        for row in csv.DictReader(stream, delimiter='\t'):
            by_path[row['path']].append(row)
    predicate = (ROOT / 'bin/openspec-validation.jq').read_bytes()
    host = INLINE.search(original('bin/h2puni-gate-steps.sh'))
    if not host or host[1].split() != predicate.split():
        raise ValueError('The published filter differs from the rehearsed predicate')
    with ZipFile(PLANS / 'rehearsed-typescript.zip') as archive:
        if options.restore_packet:
            path = options.restore_packet
            sys.stdout.buffer.write(restore(path, by_path[path], predicate, archive))
            return
        members = sorted(e['archive_entry'] for v in by_path.values() for e in v if e['archive_entry'])
        if sorted(archive.namelist()) != members:
            raise ValueError('Archive membership differs from origin records')
        predicate_paths = {str(p.relative_to(ROOT)) for p in PLANS.rglob('*.md') if FILTER in p.read_bytes()}
        candidates = git('grep', '-l', '-E', 'jq[[:blank:]]+-s[[:blank:]]+-e', BASE,
                         '--', 'docs/superpowers/plans').decode().splitlines()
        originals = {ref.split(':', 1)[1] for ref in candidates if ref.endswith('.md')
                     and inline_checks(original(ref.split(':', 1)[1]), predicate)}
        paths = by_path.keys() | predicate_paths | originals
        for path in sorted(paths):
            restore(path, by_path[path], predicate, archive)
        print(f'{sum(map(len, by_path.values()))} verified original listings (including four retired bootstrap recipes), {len(members)} archive entries, '
              f'{len(originals)} original plans checked against the shared OpenSpec predicate')


if __name__ == '__main__':
    main()
