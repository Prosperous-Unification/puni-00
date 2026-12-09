"""Replay frozen source checksums from Git objects without modifying a checkout."""
import argparse
import hashlib
from pathlib import Path
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
WIRE = "28ef7499cdddc4ae5053805ac121f9f0a1fdfb58"
WIRE_BASE = "aa249987b52fd50959b38dc01732652221b920c7"
BARREL = "libs/wbs/domain/domain/src/index.ts"
CAPTURES = {
    "authority": ("d1d2585529d553d8a1998638215d8345f379d550",
                  "task-4-authority-proofs/puni-command-authority-sha256.txt", 61),
    "authority-round1": ("3363bac036b9301e8e91bc2d36b5d1388f562d59",
                         "task-4-authority-proofs/puni-command-authority-round1-sha256.txt", 4),
    "solver-wire": (WIRE, "task-7-wire-review-proofs/puni-connected-solver-wire-sha256.txt", 74),
}


def blob(revision, path):
    return subprocess.check_output(["git", "-C", HERE, "cat-file", "blob", f"{revision}:{path}"])


def wire_barrel():
    # Proof: reading the integrated barrel directly failed the recorded SHA-256.
    # The capture predates the separate publication exports present in the integration parent.
    with tempfile.TemporaryDirectory() as folder:
        versions = []
        for name, revision in [("base", WIRE_BASE), ("parent", WIRE + "^"), ("integrated", WIRE)]:
            path = Path(folder) / name
            path.write_bytes(blob(revision, BARREL))
            versions.append(path)
        return subprocess.check_output(["git", "merge-file", "-p", *versions])


def check(capture):
    revision, name, count = CAPTURES[capture]
    paths = set()
    for row in (HERE / name).read_text().splitlines():
        expected, path = row.split("  ", 1)
        if path in paths:
            raise ValueError(f"Duplicate {capture} entry: {path}")
        paths.add(path)
        contents = wire_barrel() if (capture == "solver-wire" and path == BARREL) else blob(revision, path)
        actual = hashlib.sha256(contents).hexdigest()
        if actual != expected:
            raise ValueError(f"{capture}: {path} has SHA-256 {actual}, expected {expected}")
    if len(paths) != count:
        raise ValueError(f"{capture}: expected {count} distinct files, found {len(paths)}")
    print(f"{capture}: verified {count} path checksums")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture", choices=CAPTURES)
    check(parser.parse_args().capture)
