"""Exercise the Compose deploy and bundle install entry points using recording-only transports."""

import argparse
import csv
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
RECORDER = """#!/usr/bin/python3
import hashlib, json, os, sys
from pathlib import Path
tool, args = Path(sys.argv[0]).name, sys.argv[1:]
if tool == 'ssh' and args[0] != 'fixture.invalid':
    raise SystemExit(91)
if tool == 'scp' and not args[-1].startswith('fixture.invalid:'):
    raise SystemExit(92)
with open(os.environ['EXECUTE_TRACE'], 'a') as stream:
    stream.write(json.dumps([tool, *args]) + '\\n')
if tool == 'ssh' and args[-1].startswith('for t in be gw fe;'):
    print('== be absent\\n== gw absent\\n== fe absent')
elif tool == 'ssh' and args[-1].startswith('sha256sum '):
    for path in args[-1].split()[1:]:
        print(hashlib.sha256(b'owned fixture bytes').hexdigest() + '  ' + path)
"""
CASES = [
    ("missing", [], "dry"), ("bare", ["--execute"], "active"),
    ("true", ["--execute=true"], "active"), ("false", ["--execute=false"], "dry"),
    ("false-after-approval", ["--execute", "--execute=false"], "dry"),
    ("empty", ["--execute="], "reject"), ("no", ["--execute=no"], "reject"),
    ("zero", ["--execute=0"], "reject"), ("case", ["--execute=False"], "reject"),
    ("separated-false", ["--execute", "false"], "reject"),
    ("extra-equals", ["--execute=false=true"], "reject"),
    ("invalid-after-approval", ["--execute", "--execute=nah"], "reject"),
    ("multiline", ["--execute=false\nx"], "reject"),
    ("multiline-after-approval", ["--execute", "--execute=false\nx"], "reject"),
]


def fixture(root):
    commands = root / "commands"
    commands.mkdir()
    for tool in ["ssh", "scp"]:
        binary = commands / tool
        binary.write_text(RECORDER)
        binary.chmod(0o700)
    for name in ["dist/tool-remote-scripts/swap.js", "dist/tool-smoke/smoke.js",
                 "apps/wbs/be-01/drizzle/0001_init/migration.sql"]:
        file = root / name
        file.parent.mkdir(parents=True)
        file.write_bytes(b"owned fixture bytes")
    home, trace = root / "home", root / "trace"
    home.mkdir()
    env = {"PATH": str(commands) + os.pathsep + os.defpath, "HOME": str(home),
           "GIT_CONFIG_NOSYSTEM": "1", "CI": "1", "GSETTINGS_BACKEND": "memory",
           "REGISTRY_DEPLOYMENT_ENROLLMENT": str(root / "absent"), "EXECUTE_TRACE": str(trace)}
    def git(*args):
        return subprocess.check_output(["git", *args], cwd=root, env=env, text=True).strip()
    git("init", "-q")
    (root / ".git/info/exclude").write_text("/home/\n/release.json\n/trace\n")
    git("add", ".")
    git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-qm", "fixture")
    head, digest = git("rev-parse", "HEAD"), "sha256:" + "a"*64
    release = root / "release.json"
    release.write_text(json.dumps({"gw": {"sha": head, "digest": digest,
        "ref": "registry.test/wbs-gw-01:" + head, "image": "registry.test/wbs-gw-01@" + digest}}))
    return release, trace, env


def replay(bun):
    stream = io.StringIO()
    writer = csv.writer(stream, delimiter="\t", lineterminator="\n")
    writer.writerow(["command", "selection", "status", "transports", "mutation_transports"])
    with tempfile.TemporaryDirectory(prefix="puni-execution-mode-") as temporary:
        root = Path(temporary)
        release, trace, env = fixture(root)
        for label, flags, expected in CASES:
            for command, entry, extra in [
                ("deploy", "tools/tool-deploy/src/deploy.ts", ["gw", "--bundle=" + str(release)]),
                ("install", "tools/tool-remote-scripts/src/install.ts", []),
            ]:
                trace.write_text("")
                response = subprocess.run([bun, ROOT / entry, "--host=fixture.invalid", *extra, *flags],
                                          cwd=root, env=env, capture_output=True)
                calls = [json.loads(line) for line in trace.read_text().splitlines()]
                if command == "deploy":
                    mutations = sum("swap.js" in call[-1] and "--execute" in call[-1] for call in calls)
                    if expected == "dry" and not (len(calls) == 1 and calls[0][0] == "ssh" and
                                                   calls[0][-1].startswith("for t in be gw fe;")):
                        raise ValueError("Unexpected dry-run transport: " + label)
                else:
                    mutations = len(calls)
                counts = (response.returncode, len(calls), mutations)
                required = {"reject": (1, 0, 0), "dry": (0, 1 if command == "deploy" else 0, 0),
                            "active": (0, 6, 1) if command == "deploy" else (0, 4, 4)}[expected]
                if counts != required:
                    raise ValueError(f"{command} {label}: {counts} versus {required}")
                writer.writerow([command, label, *counts])
    return stream.getvalue()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bun", default=shutil.which("bun"))
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    if not args.bun:
        parser.error("Supply the path to the pinned Bun binary")
    observed = replay(str(Path(args.bun).resolve()))
    receipt = HERE / "deploy-execution.tsv"
    if args.write:
        receipt.write_text(observed)
    elif receipt.read_text() != observed:
        raise ValueError("Execution selection receipt differs")
    print(f"{len(observed.splitlines()) - 1} recorded entry-point cases passed")
