"""Replay the reviewed historical §9.1 Bash blocks in disposable local repositories."""
import csv
import hashlib
import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
EVIDENCE = Path(__file__).with_name("plan-remaining-patch-rehearsals.tsv")


def git(*args, cwd=None):
    return subprocess.check_output(["git", *args], cwd=cwd)


def digest(content):
    return hashlib.sha256(content).hexdigest()


def section(document):
    heading = document.index(b"### 9.1 ")
    return re.search(rb"^(`{3,4})sh\n(.*?)^\1$", document[heading:], re.M | re.S)[2]


def changed_tree(tree):
    paths = git("ls-files", "-moz", "--exclude-standard", cwd=tree).split(b"\0")
    files = {}
    for name in sorted(set(os.fsdecode(s) for s in paths if s)):
        path = tree / name
        files[name] = digest(path.read_bytes()) if path.is_file() else "deleted"
    return [len(files), digest(json.dumps(files, sort_keys=True).encode())]


def replay(row, variant, repo):
    packet = Path(row["packet"])
    document = (repo / packet).read_bytes() if variant == "current" else git("show", BASE + ":" + str(packet))
    program = section(document)
    if digest(program) != row[variant + "_bash_sha256"]:
        raise ValueError(f"{packet}: unreviewed {variant} shell block")

    with TemporaryDirectory(prefix="packet-rehearsal-") as scratch:
        folder = Path(scratch)
        checkout, temp = folder / "repo", folder / "scratch"
        git("clone", "-q", "--shared", "--no-checkout", str(repo), str(checkout))
        temp.mkdir()
        if row["head"] != "-":
            git("update-ref", "--no-deref", "HEAD", row["head"], cwd=checkout)
        (checkout / packet.parent).mkdir(parents=True)
        (checkout / packet).write_bytes(document)
        if variant == "current":
            reader = next(repo.glob("docs/superpowers/plans/*/read-frontend-plan-patches.sh"))
            for source in [reader, (repo / packet).with_name(packet.stem + "-patches.tar.gz")]:
                dest = checkout / source.relative_to(repo)
                dest.parent.mkdir(parents=True, exist_ok=True)
                dest.symlink_to(source)
        env = dict(os.environ, TMPDIR=str(temp), REAL_BASE=row["real_base"] if row["real_base"] != "-" else "")
        if row["packet"].endswith("j-project-runtime.md"):
            modules = (repo / "node_modules").resolve(strict=True)
            prettier = (modules / ".bin/prettier").resolve(strict=True)
            (checkout / "node_modules").symlink_to(modules)
            # Only the already-installed Prettier is needed by this historical command.
            # Its bunx invocation cannot fall back to downloading a dependency.
            shim = folder / "bunx"
            shim.write_text('#!/bin/sh\n[ "$1" = prettier ] || exit 64\nshift\nexec "$PACKET_BUN" "$PACKET_PRETTIER" "$@"\n')
            shim.chmod(0o755)
            bun = shutil.which("bun")
            if not bun:
                raise ValueError("j requires Bun and the locally installed Prettier")
            env.update(PATH=str(folder) + os.pathsep + env["PATH"], PACKET_BUN=bun, PACKET_PRETTIER=str(prettier))
        output = subprocess.check_output(["bash", "-euo", "pipefail", "-c", program], cwd=checkout, env=env)
        trees = sorted(changed_tree(tree) for tree in temp.glob("*/tree"))
        if len(trees) != int(row["modes"]) or digest(output) != row["stdout_sha256"] or digest(json.dumps(trees).encode()) != row["trees_sha256"]:
            raise ValueError(f"{packet}: {variant} rehearsal differs")
        return output, trees


if __name__ == "__main__":
    repository = Path(os.fsdecode(git("rev-parse", "--show-toplevel")).strip())
    with EVIDENCE.open() as evidence:
        for record in csv.DictReader(evidence, delimiter="\t"):
            historical, current = [replay(record, variant, repository) for variant in ("original", "current")]
            if historical != current:
                raise ValueError(f"{record['packet']}: replay differs")
            print(f"{record['packet']} — {record['modes']} matching rehearsal modes", flush=True)
