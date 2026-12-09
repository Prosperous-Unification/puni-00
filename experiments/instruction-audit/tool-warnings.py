"""Attribute complete warning blocks in pinned test logs to the locked Vite and Nx formatters."""
import argparse
import csv
import gzip
import os
from pathlib import Path
import re
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
LEDGER = HERE / 'tool-warning-claims.tsv.gz'
BASE = '646f8bdd175eeb6d70ae7931bf122c8c55404ec1'
LOCATION = re.compile(rb'(?<=\.ts):[1-9][0-9]*:[1-9][0-9]*(?=\))')
ANSI = re.compile(rb'\x1b\[[0-9;]*m')


def run_node(source, *args, env):
    return subprocess.check_output(['node', '--input-type=module', '-e', source, *args],
                                   cwd=ROOT, env=env, stderr=subprocess.STDOUT).splitlines()


def witnesses():
    env = {name: value for name, value in os.environ.items() if name in ('PATH', 'HOME')}
    env.update({'NO_COLOR': '1', 'CODEX_SANDBOX_NETWORK_DISABLED': '1', 'CODEX_THREAD_ID': 'fixture',
                'TMPDIR': '/tmp'})
    nx = run_node("""
        import hint from './node_modules/nx/dist/src/daemon/sandbox-socket-hint.js';
        console.log(hint.sandboxSocketHint({certain:true}).join('\\n'));
    """, env=env)
    assert len(nx) == 5 and b'~/.codex/config.toml' in nx[2], nx
    loader = """
        import { loadConfigFromFile } from 'vite';
        const [dir, name] = process.argv.slice(1);
        const loaded = await loadConfigFromFile({command:'build', mode:'test'}, dir+'/'+name, dir);
        if (loaded?.config.root !== dir) throw Error('Fixture root changed');
    """
    with tempfile.TemporaryDirectory() as folder:
        root = Path(folder)
        (root/'package.json').write_text('{"type":"module"}')
        base = root/'vitest.config.ts'
        base.write_text('export default {root: __dirname};\n')
        (root/'vitest.node-suites.json').write_text('{"suites":[]}')
        suites = root/'vitest.node-suites.ts'
        suites.write_text('import manifest from "./vitest.node-suites.json"; export default manifest.suites;\n')
        zoned = root/'vitest.zoned.config.ts'
        zoned.write_text('import base from "./vitest.config"; export default base;\n')
        unit = root/'vitest.node.config.ts'
        unit.write_text('import base from "./vitest.config";\nimport suites from "./vitest.node-suites";\nexport default {...base, suites};\n')
        patterns = []
        for file in (base, zoned, unit):
            emitted = run_node(loader, folder, file.name, env=env)
            assert emitted[0].startswith(b'(!) Your Vite config') and emitted[-1].startswith(b'Set `VITE_CONFIG_'), emitted
            patterns.append(tuple(LOCATION.sub(b':#:#', line) for line in emitted))
        assert [len(block) for block in patterns] == [3, 4, 6]
        base.write_text('export default {root: import.meta.dirname};\n')
        suites.write_text(suites.read_text().replace('.json";', '.json" with {type:"json"};'))
        unit.write_text(unit.read_text().replace('.config"', '.config.ts"').replace('-suites"', '-suites.ts"'))
        assert not run_node(loader, folder, unit.name, env=env)
    return {'vite': patterns, 'nx': [tuple(nx)]}


def recognize(lines, patterns):
    found = {}
    version = re.compile(rb'\s*RUN\s+v[0-9]+\.')
    captured_streams = (bool(lines) and lines[0].startswith(b"Command: ['bunx', 'vitest', 'run',")
                        and any(version.match(line) for line in lines[:30]))
    for tool, blocks in patterns.items():
        for block in blocks:
            for i, line in enumerate(lines):
                if line != block[0]:
                    continue
                end = i + len(block)
                actual = tuple(LOCATION.sub(b':#:#', ln) for ln in lines[i:end])
                if tool == 'vite' and len(actual) == len(block):
                    # The bundler reports imported modules in either traversal order.
                    if actual[-1] != block[-1] or sorted(actual[1:-1]) != sorted(block[1:-1]):
                        continue
                elif actual != block:
                    continue
                if tool == 'vite' and not (any(version.match(ln) for ln in lines[end:end + 5])
                                          or captured_streams and any(ln.lstrip().startswith(b'Test Files ')
                                                                      for ln in lines[max(0,i-35):i])):
                    continue
                if tool == 'nx' and b'Plugins that expect isolation may misbehave, and this is slower than a worker.' not in lines[max(0,i-4):i]:
                    continue
                for line_index in range(i, end):
                    found[line_index + 1] = (tool, i + 1)
    return found


def rows(name):
    with (gzip.open(HERE / name, 'rt') if name.endswith('.gz') else (HERE/name).open()) as stream:
        yield from csv.DictReader(stream, delimiter='\t')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--write', action='store_true')
    args = parser.parse_args()
    patterns = witnesses()
    good = [ln.replace(b':#:#', b':3:12') for ln in patterns['vite'][2]] + [b'', b' RUN  v5.0.0 /fixture']
    assert len(recognize(good, patterns)) == 6
    reordered = good.copy()
    reordered[3], reordered[4] = reordered[4], reordered[3]
    assert len(recognize(reordered, patterns)) == 6
    repeated = reordered.copy()
    repeated[3] = repeated[4]
    assert not recognize(repeated, patterns)
    assert not recognize(reordered[:3] + reordered[4:], patterns)
    for old, new in [(b'Your Vite', b'Our Vite'), (b':3:12', b':0:12'),
                     (b'vitest.config.ts:', b'other.ts:'), (b'RUN ', b'STOP ')]:
        assert not recognize([ln.replace(old, new) for ln in good], patterns)
    paths = subprocess.check_output(['git','grep','-Ilz','-F','-e','VITE_CONFIG_NATIVE_IGNORE_WARNING',
                                     '-e','Get permission to create sockets',BASE],cwd=ROOT)
    paths = {entry.split(b':',1)[1].decode() for entry in paths.split(b'\0') if entry}
    blocks = {}
    for row in rows('files.tsv'):
        if row['snapshot'] != 'baseline' or row['role'] != 'text-record' or row['path'] not in paths:
            continue
        contents = subprocess.check_output(['git','cat-file','blob',row['git_blob']],cwd=ROOT)
        lines = [ANSI.sub(b'', line.rstrip(b'\r')) for line in contents.split(b'\n')]
        found = recognize(lines, patterns)
        if found:
            blocks[row['file_id']] = found
    result = ['file_id\tstart_byte\tend_byte\tfirst_line\tlast_line\tscope\towner\tobservation\tclass\tinitial']
    for r in rows('claims.tsv.gz'):
        found = blocks.get(r['file_id'])
        if not found:
            continue
        evidence = {found.get(i) for i in range(int(r['start_line']),int(r['end_line'])+1)}
        if len(evidence) != 1 or None in evidence:
            continue
        (tool, first), = evidence
        owner = 'vite.loadConfigFromFile' if tool == 'vite' else 'nx.sandboxSocketHint'
        result.append('\t'.join([r[k] for k in ('file_id','start_byte','end_byte','start_line','end_line')]
                                + ['qualified',owner,f'Complete emitted block at line {first}.','H',r['class']]))
    raw = ('\n'.join(result)+'\n').encode()
    if args.write:
        LEDGER.write_bytes(gzip.compress(raw,mtime=0))
    elif raw != gzip.decompress(LEDGER.read_bytes()):
        raise ValueError('Warning ledger differs')
    print(f'{len(result)-1} ranges, {len(blocks)} captures, '
          f'{sum(len(set(found.values())) for found in blocks.values())} warning blocks')


if __name__ == '__main__':
    main()
