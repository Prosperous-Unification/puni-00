"""Locate runner records in immutable evidence files and reconcile their case counts."""

import argparse
import csv
import gzip
import hashlib
import io
import re
import subprocess
from collections import Counter
from pathlib import Path

AUDIT = Path(__file__).resolve().parent
ROOT = AUDIT.parents[1]
CASE = re.compile(r'^\((pass|fail|skip|todo)\) .+')
SUITE = re.compile(r'^[\w./-]+\.(?:test|spec)\.[cm]?[jt]sx?:$')
COUNT = re.compile(r'^\s*(\d+) (pass|fail|skip|todo|filtered out|expect\(\) calls?)$')
END = re.compile(r'^Ran (\d+) tests? across (\d+) files?\. \[[^\]]+\]$')
EXIT = re.compile(r'^exit=([01])$')


def mark_assertion(lines, start, stop, labels):
    """Record only a Bun assertion with a source caret, a matcher and a terminal stack frame."""
    block = lines[start:stop]
    matchers = [i for i, line in enumerate(block) if line.startswith('error: expect(received).')]
    if len(matchers) != 1 or not block[-1].lstrip().startswith('at '):
        return
    matcher = matchers[0]
    if matcher < 2 or not re.fullmatch(r'\s*\^+', block[matcher - 1]):
        return
    before = matcher - 2
    while before >= 0 and re.match(r'^\d+ \|', block[before]):
        labels[start + before + 1] = 'source displayed by failed assertion'
        before -= 1
    if before == matcher - 2:
        return
    labels[start + matcher] = 'assertion caret'
    labels[start + matcher + 1] = 'failed matcher'
    for i in range(matcher + 1, len(block)):
        line = block[i]
        if line.startswith(('Expected', 'Received', '+ ', '- ')):
            role = 'assertion difference'
        elif line.lstrip().startswith('at ') and re.search(r':\d+:\d+\)?$', line):
            role = 'recorded stack location'
        elif re.fullmatch(r' +(?:[\w."-]+: .+|[][{}(),]+|"(?:[^"\\]|\\.)*",?)', line):
            role = 'value printed by failed matcher'
        else:
            continue
        labels[start + i + 1] = role


def read_run(raw):
    try:
        lines = raw.decode().split('\n')
    except UnicodeDecodeError:
        return None
    lines = [line.removesuffix('\r') for line in lines]
    while lines and not lines[-1]:
        lines.pop()
    if not lines or not re.fullmatch(r'bun test v\d[^\n]*', lines[0]):
        return None
    exit_status = EXIT.fullmatch(lines[-1])
    exit_line = len(lines)
    if exit_status:
        lines.pop()
        while lines and not lines[-1]:
            lines.pop()
        if not lines:
            return None
    end = END.fullmatch(lines[-1])
    if not end or sum(bool(END.fullmatch(line)) for line in lines) != 1:
        return None
    footer = {}
    labels = {1: 'runner version', len(lines): 'suite totals'}
    i = len(lines) - 2
    while i > 0 and (count := COUNT.fullmatch(lines[i])):
        key = count[2]
        if key in footer:
            return None
        footer[key] = int(count[1])
        labels[i + 1] = 'run summary'
        i -= 1
    if not {'pass', 'fail'} <= footer.keys():
        return None
    events = Counter()
    suites = []
    failures = []
    previous_event = 1
    recap = None
    recap_failures = []
    for number, line in enumerate(lines[1:i + 1], 2):
        if not line:
            continue
        if re.fullmatch(r'\d+ tests? failed:', line):
            if recap is not None:
                return None
            recap = int(line.split()[0])
            labels[number] = 'failure recap'
        elif recap is not None:
            if not line.startswith('(fail) '):
                return None
            recap_failures.append(line)
            labels[number] = 'repeated failure in runner recap'
        elif SUITE.fullmatch(line):
            previous_event = number
            suites.append(line[:-1])
            labels[number] = 'suite path'
        elif case := CASE.fullmatch(line):
            if not suites:
                return None
            events[case[1]] += 1
            labels[number] = 'case ' + case[1]
            if case[1] == 'fail':
                mark_assertion(lines, previous_event, number - 1, labels)
                failures.append(line)
            previous_event = number
    if not suites or len(suites) != len(set(suites)) or len(suites) != int(end[2]):
        return None
    if any(events[k] != footer.get(k, 0) for k in ['pass', 'fail', 'skip', 'todo']):
        return None
    if sum(events.values()) != int(end[1]):
        return None
    if recap is not None and (recap != len(failures) or recap_failures != failures):
        return None
    if exit_status:
        if int(exit_status[1]) != int(events['fail'] > 0):
            return None
        labels[exit_line] = 'wrapper exit status'
    return labels, len(suites), events


def verify_parser(raw):
    parsed = read_run(raw)
    if not parsed or parsed[2]['fail'] != 4:
        raise ValueError('Expected four original failures in the collection control')
    example = next(line for line in raw.splitlines(keepends=True) if line.startswith(b'(fail) '))
    if raw.count(example) != 2:
        raise ValueError('Expected the original event and its later recap')
    recap = raw.rindex(example)
    faults = {
        'recap without original failure': raw.replace(example, b'', 1),
        'different recapped failure': raw[:recap] + raw[recap:].replace(example, b'(fail) another case\n', 1),
        'incorrect failure total': raw.replace(b' 4 fail\n', b' 3 fail\n'),
        'truncated footer': raw[:raw.rindex(b'Ran ')],
    }
    for name, altered in faults.items():
        if altered == raw or read_run(altered) is not None:
            raise ValueError('Accepted ' + name)
    note = b'arbitrary narrative on stdout'
    altered = raw.replace(b'error: expect(', note + b'\nerror: expect(', 1)
    extra = read_run(altered)
    if not extra or altered.splitlines().index(note) + 1 in extra[0]:
        raise ValueError('Narrative on stdout was credited as a runner record')
    wrapped = raw.rstrip(b'\n') + b'\n\nexit=1\n'
    observed = read_run(wrapped)
    if not observed or observed[0].get(len(wrapped.splitlines())) != 'wrapper exit status':
        raise ValueError('Lost the complete recorded failure with its wrapper exit status')
    if read_run(wrapped.replace(b'exit=1\n', b'exit=0\n')) is not None:
        raise ValueError('Accepted exit zero for a reported failure')


def read_blob(pipe, oid):
    pipe.stdin.write(oid.encode() + b'\n')
    pipe.stdin.flush()
    identity, kind, size = pipe.stdout.readline().split()
    if identity.decode() != oid or kind != b'blob':
        raise ValueError(oid)
    raw = pipe.stdout.read(int(size))
    if pipe.stdout.read(1) != b'\n' or len(raw) != int(size):
        raise ValueError('Incomplete blob ' + oid)
    return raw


def ledger():
    runs = {}
    with (AUDIT / 'files.tsv').open() as inventory, subprocess.Popen(
        ['git', 'cat-file', '--batch'], cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
    ) as pipe:
        for f in csv.DictReader(inventory, delimiter='\t'):
            path = f['path']
            if (f['snapshot'] != 'baseline' or '/evidence/' not in path
                    or not path.endswith(('.txt', '.log')) or f['git_mode'] != '100644'):
                continue
            raw = read_blob(pipe, f['git_blob'])
            if path == 'openspec/changes/set-step-node-parallelism/evidence/saved-plan-2026-10-17/collection.txt':
                verify_parser(raw)
            parsed = read_run(raw)
            if parsed:
                runs[f['file_id']] = (path, *parsed)
        pipe.stdin.close()
        if pipe.wait():
            raise RuntimeError('git cat-file failed')
    output = io.StringIO()
    writer = csv.writer(output, delimiter='\t', lineterminator='\n')
    writer.writerow('file_id start_byte end_byte first_line last_line coverage owner reading class initial_class'.split())
    count = 0
    with gzip.open(AUDIT / 'claims.tsv.gz', 'rt') as claims:
        for row in csv.DictReader(claims, delimiter='\t'):
            if row['file_id'] not in runs:
                continue
            path, labels, suites, events = runs[row['file_id']]
            first, last = int(row['start_line']), int(row['end_line'])
            kinds = [labels.get(i) for i in range(first, last + 1)]
            if None in kinds:
                continue
            role = ', '.join(dict.fromkeys(kinds))
            reading = (f'Archived Bun {role}. The individual cases reconcile to {events["pass"]} passing '
                       f'and {events["fail"]} failing across {suites} suite(s).')
            writer.writerow([row['file_id'], row['start_byte'], row['end_byte'], first, last,
                             'qualified', path, reading, 'H', row['class']])
            count += 1
    return output.getvalue().encode(), len(runs), count


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--write', action='store_true')
    group.add_argument('--verify', action='store_true')
    args = parser.parse_args()
    body, runs, spans = ledger()
    dest = AUDIT / 'archived-bun-run-ranges.tsv.gz'
    if args.write:
        dest.write_bytes(gzip.compress(body, mtime=0))
    elif gzip.decompress(dest.read_bytes()) != body:
        raise ValueError('Archived Bun records differ from the indexed Git blobs')
    print(f'{runs} reconciled Bun transcripts, {spans} original spans; SHA-256 {hashlib.sha256(body).hexdigest()}')
