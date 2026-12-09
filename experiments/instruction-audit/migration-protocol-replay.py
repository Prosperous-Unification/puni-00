"""Run the rollback protocol's local oracles, trace a real Job, or verify its original spans."""

import csv
import ctypes as ct
import errno
import gzip
import os
from pathlib import Path
import re
import shutil
import socket
import sqlite3
import subprocess
import sys
import tempfile


AUDIT = Path(__file__).resolve().parent
ROOT = AUDIT.parents[1]
APP = ROOT / 'apps/wbs/be-01'
SOURCE = 'openspec/changes/restore-applied-migration-set/specs/applied-migration-set-rollback/spec.md'


def restrict_network():
    class Comparison(ct.Structure):
        _fields_ = [('arg', ct.c_uint), ('op', ct.c_int), ('first', ct.c_uint64), ('second', ct.c_uint64)]

    lib = ct.CDLL('libseccomp.so.2')
    lib.seccomp_init.argtypes = [ct.c_uint32]
    lib.seccomp_init.restype = ct.c_void_p
    lib.seccomp_rule_add_array.argtypes = [ct.c_void_p, ct.c_uint32, ct.c_int, ct.c_uint, ct.POINTER(Comparison)]
    lib.seccomp_load.argtypes = [ct.c_void_p]
    lib.seccomp_release.argtypes = [ct.c_void_p]
    policy = lib.seccomp_init(0x7fff0000)  # SCMP_ACT_ALLOW
    if not policy:
        raise RuntimeError('seccomp initialization failed')
    try:
        # Keep local Bun IPC. Refuse Internet/packet sockets and asynchronous socket creation.
        for name, conditions in [(b'socket', [Comparison(0, 1, socket.AF_UNIX, 0)]), (b'io_uring_setup', [])]:
            syscall = lib.seccomp_syscall_resolve_name(name)
            if syscall < 0 or lib.seccomp_rule_add_array(policy, 0x50000 | errno.EPERM, syscall, len(conditions), (Comparison * len(conditions))(*conditions)):
                raise RuntimeError('cannot install network restriction for ' + name.decode())
        if lib.seccomp_load(policy):
            raise RuntimeError('cannot activate network restriction')
    finally:
        lib.seccomp_release(policy)
    try:
        with socket.socket(socket.AF_INET): pass
    except PermissionError:
        return
    raise RuntimeError('Internet socket unexpectedly allowed')


def verify():
    def table(name):
        opener = gzip.open if name.endswith('.gz') else open
        with opener(AUDIT / name, 'rt') as stream:
            yield from csv.DictReader(stream, delimiter='\t')

    original = {r['start_byte']: r for r in table('claims.tsv.gz') if r['file_id'] == '14176'}
    source = subprocess.check_output(['git', 'show', '646f8bdd:' + SOURCE], cwd=ROOT)
    owners = {r['owner'] for r in table('migration-protocol-owners.tsv')}
    headings = []
    for row in table('migration-protocol-claims.tsv.gz'):
        old = original.pop(row['start_byte'])
        assert row['file_id'] == '14176' and row['initial_class'] == old['class']
        assert (row['end_byte'], row['start_line']) == (old['end_byte'], old['start_line'])
        wording = source[int(row['start_byte']):int(row['end_byte'])].strip()
        if row['decision'] == 'structure':
            assert wording.startswith(b'##')
            headings.append(wording)
        else:
            assert row['decision'] in {'checked', 'partial', 'clarified'} and set(row['owners'].split(',')).issubset(owners)
    assert not original and headings == [line for line in (ROOT / SOURCE).read_bytes().splitlines() if line.startswith(b'##')]
    print('All 81 ranges and 24 section, requirement and scenario headings verified.')


def cases():
    directory = 'tools/tool-deploy/src/k8s/'
    remote = 'tools/tool-remote-scripts/src/'
    groups = [
        ['apps/wbs/be-01/src/migration-cli.db.test.ts', 'libs/wbs/adapters/store-sqlite/src/migrate-down.db.test.ts'],
        [remote + 'swap-migration.db.test.ts', remote + 'lib/migration-capture-file.test.ts'],
        ['-t', 'status captures before migration|attempt capture cannot be persisted|persisted capture cannot be read back|attempt capture only once', remote + 'swap.test.ts'],
        ['-t', '^(?!.*loads rollback admission).*(?:BACKEND_TASK_SCRIPT against the real be-01 migrations|capture Job audience preflight|captureFromReport|manual recovery command with the pinned|foreign capture before rendering|capture Job manifest)', directory + 'execute-adapter.test.ts'],
        ['-t', 'captured schema|legacy capture|without its capture|resumed capture|durable capture|foreign capture|candidate capability capture|restored hash|duplicate restored|rollback fails|later rollback step fails|edited down migration|migration Job that completed|after writes reopen|rolls back with Flux|keeps Flux suspended', directory + 'execute.test.ts'],
    ]
    for arguments in groups:
        subprocess.run(['bun', 'test', '--timeout=60000', *arguments], cwd=ROOT, check=True)


def trace():
    with tempfile.TemporaryDirectory(prefix='migration-protocol-trace-') as scratch:
        directory = Path(scratch)
        db = directory / 'source.sqlite'
        sqlite3.connect(db).close()
        job = directory / 'job.js'
        recording = directory / 'syscalls'
        snapshot = directory / 'snapshots' / 'observation.sqlite'
        env = dict(PATH=os.environ['PATH'], DB_PATH=str(db), PUNI_TASK='capture', PUNI_RELEASE='observation',
                   PUNI_SNAPSHOT_DIR=str(snapshot.parent), WBS_MCP_AUTHORIZATION_SERVER='https://wbs.example/mcp/oauth')
        subprocess.run(['bun', '-e', "import {BACKEND_TASK_SCRIPT} from './tools/tool-deploy/src/k8s/execute'; await Bun.write(process.argv[1],BACKEND_TASK_SCRIPT)", str(job)], env=env, cwd=ROOT, check=True)
        subprocess.run(['bun', 'run', 'src/migrate-cli.ts'], env=env, cwd=APP, check=True, stdout=subprocess.DEVNULL)
        subprocess.run(['strace', '-f', '-e', 'trace=execve,open,openat', '-s', '240', '-o', str(recording), 'bun', str(job)], env=env, cwd=APP, stdout=subprocess.DEVNULL, check=True)
        roles = {}
        events = []
        for line in recording.read_text().splitlines():
            pid = line.split(maxsplit=1)[0]
            if 'execve(' in line and ' = 0' in line:
                match = re.search(r'"src/([^"]+-cli\.ts)"', line)
                roles[pid] = match[1] if match else 'Job'
                events.append((roles[pid], 'exec'))
            elif ('openat(' in line or 'open(' in line) and f'"{db}"' in line:
                events.append((roles[pid], 'source-ro' if 'O_RDONLY' in line else 'source-rw'))
            elif ('openat(' in line or 'open(' in line) and f'"{snapshot}"' in line:
                events.append((roles[pid], 'snapshot-ro' if 'O_RDONLY' in line else 'snapshot-create'))
        assert events == [
            ('Job', 'exec'), ('migrate-capabilities-cli.ts', 'exec'), ('mcp-service-settings-check-cli.ts', 'exec'),
            ('mcp-service-settings-check-cli.ts', 'source-ro'), ('trusted-issuer-audience-check-cli.ts', 'exec'),
            ('trusted-issuer-audience-check-cli.ts', 'source-ro'), ('Job', 'source-rw'),
            ('Job', 'snapshot-create'), ('Job', 'snapshot-ro'), ('Job', 'snapshot-ro'),
        ], events
        for role, operation in events:
            print(role, operation)


if __name__ == '__main__':
    operation, = sys.argv[1:]
    if operation == 'verify':
        verify()
    elif operation in ('cases', 'trace'):
        restrict_network()
        if not shutil.which('bun') or subprocess.check_output(['bun', '--version'], text=True).strip() != '1.4.4':
            raise SystemExit('Put Bun 1.4.4 on PATH.')
        (cases if operation == 'cases' else trace)()
    else:
        raise SystemExit('Expected verify, cases or trace.')
