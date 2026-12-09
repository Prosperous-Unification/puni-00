"""Review durable solver test records and optionally reproduce the historical compiler output."""
import argparse
import csv
import gzip
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile

AUDIT = Path(__file__).resolve().parent
ROOT = AUDIT.parents[1]
BASE = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1'
COMPILER_BASE = '61461cc54b11235f0f3cab4a846107019a364c30'
PACKET = Path('openspec/changes/cross-project-dependencies/evidence/task-7-durable-contracts')
LEDGER = AUDIT / 'durable-solver-receipt-ranges.tsv'
RECAP = re.compile(r'^ (\d+) (pass|fail|expect\(\) calls)$')
END = re.compile(r'^Ran \d+ tests? across \d+ files?\. \[[\d.]+m?s\]$')


def git(*args):
    return subprocess.check_output(['git', *args], cwd=ROOT)


def captured(name):
    path = PACKET / name
    original = git('show', f'{BASE}:{path}')
    assert original == (ROOT / path).read_bytes()
    return original


def replay_typecheck(original):
    with tempfile.TemporaryDirectory(prefix='durable-solver-baseline-') as temp:
        checkout = Path(temp)
        git('clone', '--quiet', '--shared', '--no-checkout', str(ROOT), str(checkout))
        git('-C', str(checkout), 'checkout', '--quiet', '--detach', COMPILER_BASE)
        (checkout / 'node_modules').symlink_to(ROOT / 'node_modules', target_is_directory=True)
        version = subprocess.check_output(['bunx', 'tsc', '--version'], cwd=checkout, text=True).strip()
        assert version == 'Version 7.0.2', version
        invocation = subprocess.run(
            ['bunx', 'tsc', '--build', '--force', 'libs/wbs/domain/contracts/tsconfig.json'],
            cwd=checkout, env={**os.environ, 'CI': '1'}, check=False,
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
        )
        assert invocation.returncode == 2
        assert invocation.stdout == original, 'Historical compiler output differs'


def review(replay):
    eligible = {}
    historical = 'Original capture records the completed runner count or named case.'
    diagnostic = 'Exact archived TypeScript 7.0.2 output from the recorded historical baseline, which replays byte for byte.'
    compiler = captured('baseline-typecheck.txt')
    names = re.findall(rb'^(.+?)\((\d+),(\d+)\): error (TS\d+): ', compiler, re.M)
    source_path = b'libs/wbs/domain/contracts/src/http/unavailable-consumer-shapes.test.ts'
    assert names == [(source_path, b'53', b'87', b'TS2769'), (source_path, b'87', b'83', b'TS2769')]
    if replay:
        replay_typecheck(compiler)
    eligible['baseline-typecheck.txt'] = {
        line: (f'{COMPILER_BASE}:{source_path.decode()}', diagnostic)
        for line in range(1, len(compiler.splitlines()) + 1)
    }
    for name, expected in [('focused-tests.txt', (38, 0, 849)), ('package-tests.txt', (554, 0, 2513))]:
        lines = captured(name).decode().splitlines()
        counts = [int(match[1]) for line in lines if (match := RECAP.fullmatch(line))]
        assert tuple(counts) == expected
        eligible[name] = {
            index: (str(PACKET / name), historical)
            for index, line in enumerate(lines, 1)
            if RECAP.fullmatch(line) or END.fullmatch(line)
            or line.startswith('(pass) ')
            or line.startswith(' NX   Successfully ran target test for project ')
        }

    roster = json.loads(captured('mutations.json'))
    transcript = captured('mutation-failures.txt').decode()
    sections = list(re.finditer(r'^([^\n]+)\nexit (-?\d+)\n', transcript, re.M))
    assert len(roster) == len(sections) == len({item['fault'] for item in roster}) == 99
    receipt_owner = str(PACKET / 'mutations.json')
    watched = {}
    total_events = 0
    total_unique = 0
    for index, (row, head) in enumerate(zip(roster, sections, strict=True)):
        assert head[1] == row['fault'] and int(head[2]) == row['exit'] == 1
        bound = sections[index + 1].start() if index + 1 < len(sections) else len(transcript)
        start = transcript.count('\n', 0, head.start()) + 1
        watched[start] = watched[start + 1] = (
            receipt_owner, f'The original roster records fault {index + 1} and exit 1.'
        )
        lines = transcript[head.end():bound].splitlines()
        failures = [line for line in lines if line.startswith('(fail) ')]
        unique = list(dict.fromkeys(failures))
        assert unique == row['failedTests']
        assert [int(match[1]) for line in lines if (match := RECAP.fullmatch(line)) and match[2] == 'fail'] == [len(unique)]
        total_events += len(failures)
        total_unique += len(unique)
        for i, line in enumerate(lines, start + 2):
            if line in unique or RECAP.fullmatch(line) or END.fullmatch(line):
                watched[i] = (
                    receipt_owner, f'Fault {index + 1} retains its named outcomes and original runner summary.'
                )
    assert (total_events, total_unique) == (285, 216)
    eligible['mutation-failures.txt'] = watched

    journal_bytes = git('show', f'{BASE}:{PACKET}/verify.md')
    journal = journal_bytes.decode().splitlines()
    new_journal = (ROOT / PACKET / 'verify.md').read_text()
    explanations = {
        'Configured package target': (
            str(PACKET / 'package-tests.txt'), 'The archived Nx output records the uncached package test target and its run summary.'
        ),
        '**99 / 99**': (
            receipt_owner, 'The archived roster and corresponding completed sections bind 99 failed mutations to named cases.'
        ),
    }
    eligible['verify.md'] = {}
    for prefix, finding in explanations.items():
        index, text = next((i, line) for i, line in enumerate(journal, 1) if line.startswith('- ' + prefix))
        assert text not in new_journal
        eligible['verify.md'][index] = finding
    selected = {}
    with (AUDIT / 'files.tsv').open() as sources:
        for row in csv.DictReader(sources, delimiter='\t'):
            path = Path(row['path'])
            if row['snapshot'] == 'baseline' and path.parent == PACKET and path.name in eligible:
                selected[row['file_id']] = path.name
    content = io.StringIO()
    out = csv.writer(content, delimiter='\t', lineterminator='\n')
    out.writerow('file_id start_byte end_byte first_line last_line coverage owner reading class initial_class'.split())
    with gzip.open(AUDIT / 'claims.tsv.gz', 'rt') as source:
        for row in csv.DictReader(source, delimiter='\t'):
            if row['class'] != 'U' or row['file_id'] not in selected:
                continue
            name = selected[row['file_id']]
            first, last = int(row['start_line']), int(row['end_line'])
            # The two journal bullets also contain operational qualifications. Only the counts
            # and named cases have complete evidence in the parsed report.
            if name == 'verify.md':
                wording = journal_bytes[int(row['start_byte']):int(row['end_byte'])].decode()
                if not ('554 pass' in wording or '99 / 99' in wording):
                    continue
            facts = {eligible[name].get(i) for i in range(first, last + 1)}
            if None in facts or len(facts) != 1:
                continue
            owner, explanation = facts.pop()
            out.writerow([
                row['file_id'], row['start_byte'], row['end_byte'], first, last,
                'qualified', owner, explanation, 'H', row['class'],
            ])
    return content.getvalue()


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Verification requires Python assertions')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    parser.add_argument('--replay-baseline', action='store_true')
    args = parser.parse_args()
    ledger = review(args.replay_baseline)
    if args.write:
        LEDGER.write_text(ledger)
    elif LEDGER.read_text() != ledger:
        raise ValueError('Durable solver receipt ledger differs')
    print(f'{len(ledger.splitlines()) - 1} source, output and journal ranges verified.')
