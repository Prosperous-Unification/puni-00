"""Reconcile the preannotation source-start records without executing archived commands."""

import argparse
import csv
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BASE = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1'
DOC = Path('openspec/changes/cross-project-dependencies/verify-source-start.md')
ARCHIVE = DOC.parent / 'evidence/source-start-20261030'
LEDGER = HERE / 'source-start-claims.tsv.gz'
QUERY = 'jq -er \'.[] | [(.index + 1), .id, .scope] | @tsv\' ' + str(ARCHIVE / '0016.txt')


def digest(content):
    return hashlib.sha256(content).hexdigest()


def archived_records():
    manifest = json.loads((ROOT / ARCHIVE / 'manifest.json').read_bytes())
    content = {}
    names = {}
    for row in manifest['entries']:
        carrier = row['carrier']
        assert re.fullmatch(r'\d{4}\.txt', carrier)
        if carrier not in content:
            content[carrier] = (ROOT / ARCHIVE / carrier).read_bytes()
        body = content[carrier]
        assert (len(body), digest(body)) == (row['bytes'], row['proofEpochSHA256'])
        assert row['originalPath'] not in names
        names[row['originalPath']] = row
    assert len(names) == 438 and len(content) == 315
    roster = json.loads(content['0306.txt'])
    for artifact in roster['artifacts']:
        row = names[artifact['path']]
        assert (artifact['sha256'], artifact['mode'], artifact['bytes']) == (
            row['proofEpochSHA256'], row['originalMode'], row['bytes'])
    assert len({entry['path'] for entry in roster['artifacts']}) == 429
    for control in roster['sourceControls']:
        path = control['path']
        if not control['absolute']:
            path = '/home/df/.codex/worktrees/f7f1/puni-00/' + path
        row = names[path]
        assert (row['proofEpochSHA256'], row['originalMode']) == (control['sha256'], control['mode'])
    assert len({entry['path'] for entry in roster['sourceControls']}) == 125
    assert digest(content['0000.txt']) == manifest['packetSHA256']
    assert digest(content['0313.txt']) == manifest['actualIndependentCumulative20']
    cases = json.loads(content['0016.txt'])
    assert digest(content['0016.txt']) == json.loads(content['0000.txt'])['recipesSHA256']
    assert len({case['id'] for case in cases}) == len(cases) == 20
    by_name = {Path(path).name: row['carrier'] for path,row in names.items() if '/r5-v2/' in path}
    return content, by_name, cases


def verify_phase(case, phase, read):
    expected = int(phase == 'fault')
    receipt = json.loads(read('.json'))
    wrapper = json.loads(read('.wrapper.json'))
    for record, prefix in ((receipt, ''), (wrapper, '.driver')):
        assert (record['exit'], record['signal'], record['stdoutEOF'], record['stderrEOF']) == (
            expected, None, True, True)
        for channel in ('stdout', 'stderr'):
            assert record[channel + 'SHA256'] == digest(read(prefix + '.' + channel))
    name = case['consumer']
    assert '--test-name-pattern=^isolated ' + name + '$' in receipt['argv']
    lines = read('.stderr').decode().splitlines()
    tag = 'fail' if expected else 'pass'
    outcomes = [re.fullmatch(r'\((pass|fail)\) (.+?) \[[0-9.]+ms\]', line)
                for line in lines if line.startswith(('(pass)', '(fail)'))]
    assert [match.groups() for match in outcomes if match] == [(tag, name), (tag, 'isolated ' + name)]
    assert len(outcomes) == 2
    token = 'SOURCE_RESTORATION_INNER_CUSTODY: '
    inner, = [json.loads(line.removeprefix(token)) for line in lines if line.startswith(token)]
    assert inner == dict(name=name, exitCode=expected, signal=None, stdoutEof=True, stderrEof=True)
    for label, n in [('pass', 1-expected), ('fail', expected)]:
        assert [int(m[1]) for line in lines if (m := re.fullmatch(r'\s*(\d+) '+label, line))] == [n,n]
    # Only runner metadata is evidence here. Test messages and diagnostic source can carry claims.
    return {i for i,line in enumerate(lines,1)
            if not line.strip() or line.startswith((token, '(pass)', '(fail)'))
            or re.fullmatch(r' *(?:\d+ (?:pass|fail|filtered out|expect\(\) calls)|Ran 1 test across 1 file\. \[[\d.]+[ms]+\])',line)
            or line in ('tools/tool-remote-scripts/src/lib/dependency-source-restoration.test.ts:',
                        'test/dependency-source-restoration-model-child.test.ts:')}


def produce():
    content, lookup, cases = archived_records()
    # The real failed phase must reject substitution of the corresponding restored stream.
    first = cases[0]
    first_prefix = '00-' + first['id']
    def swapped(suffix):
        phase = 'restored' if suffix == '.stderr' else 'fault'
        return content[lookup[first_prefix + '-' + phase + suffix]]
    try:
        verify_phase(first, 'fault', swapped)
    except AssertionError:
        pass
    else:
        raise ValueError('Accepted a substituted restored stream for a failed case')
    evidence = {}
    table = []
    for i, case in enumerate(cases):
        assert case['index'] == i
        prefix = f"{i:02d}-{case['id']}"
        table.append(f"{i+1}\t{case['id']}\t{case['scope']}")
        def get(suffix):
            return content[lookup[prefix + suffix]]
        accepted = json.loads(get('-accepted-local.json'))
        assert accepted['scope'] == case['scope']
        for phase in ('fault','restored'):
            def read(suffix):
                return get('-' + phase + suffix)
            eligible = verify_phase(case, phase, read)
            assert accepted[phase] == dict(original=json.loads(read('.json')),
                                           wrapper=json.loads(read('.wrapper.json')),
                                           stderrSHA256=digest(read('.stderr')))
            name = lookup[prefix + '-' + phase + '.stderr']
            evidence[str(ARCHIVE / name)] = (eligible, f"{prefix} {phase}: authenticated inner and outer Bun output.")
    original = subprocess.check_output(['git','show',f'{BASE}:{DOC}'],cwd=ROOT).decode().splitlines()
    captured = {}
    for i,line in enumerate(original,1):
        match = re.fullmatch(r'\| (\d+) `([\w-]+)` +\| (.*?) +\|',line)
        if match:
            captured[i] = '\t'.join(match.groups())
    assert list(captured.values()) == table
    revised = (ROOT / DOC).read_text()
    assert revised.count(QUERY) == 1
    assert subprocess.check_output(['jq','-er','.[] | [(.index + 1), .id, .scope] | @tsv',
                                    ARCHIVE / '0016.txt'],cwd=ROOT).decode().splitlines() == table
    evidence[str(DOC)] = (set(captured), 'The numbered recipe ID and scope match the archived machine input exactly.')
    with (HERE / 'files.tsv').open() as stream:
        ids = {r['file_id']:r['path'] for r in csv.DictReader(stream,delimiter='\t')
               if r['snapshot']=='baseline' and r['path'] in evidence}
    output = io.StringIO()
    writer = csv.writer(output,delimiter='\t',lineterminator='\n')
    writer.writerow('file_id start_byte end_byte first_line last_line scope owner observation class initial'.split())
    with gzip.open(HERE/'claims.tsv.gz','rt') as stream:
        for claim in csv.DictReader(stream,delimiter='\t'):
            path = ids.get(claim['file_id'])
            if not path:
                continue
            lines, reason = evidence[path]
            first,last = int(claim['start_line']), int(claim['end_line'])
            if not all(n in lines for n in range(first,last+1)):
                continue
            is_recipe = path == str(DOC)
            writer.writerow([claim['file_id'],claim['start_byte'],claim['end_byte'],first,last,'qualified',
                             str(ARCHIVE / ('0016.txt' if is_recipe else 'manifest.json')),
                             reason,'R' if is_recipe else 'H',claim['class']])
    return output.getvalue().encode()


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Verification requires Python assertions')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write',action='store_true')
    args = parser.parse_args()
    body = produce()
    if args.write:
        LEDGER.write_bytes(gzip.compress(body,mtime=0))
    elif body != gzip.decompress(LEDGER.read_bytes()):
        raise ValueError('Source-start ledger differs')
    print(f'20 pairs, 40 inner and outer results, 429 artifact identities, {len(body.splitlines())-1} classified ranges.')
