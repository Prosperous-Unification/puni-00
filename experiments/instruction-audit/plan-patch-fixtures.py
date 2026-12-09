"""Replay the two published extractors and locate their immutable Git-patch inputs."""

import argparse
import csv
import gzip
import hashlib
import io
import os
from pathlib import Path
import subprocess
import tarfile
import tempfile

AUDIT = Path(__file__).resolve().parent
PATH = "docs/superpowers/plans/2026-09-25-batch-7/140-3-di-bag-migration.md"
ORIGINAL = "bfbc6a7ffce8e672722fc4347e2bca0f1000d7a2"
LEDGER = AUDIT / "plan-patch-claims.tsv.gz"


def extract(packet, workspace, number):
    """Execute only the fixture-extraction segment of each published program."""
    text = packet.read_text()
    if number == 0:
        start = 'mkdir -p "$TMPDIR/patches" "$TMPDIR/mutations"'
        end = 'bash -n "$TMPDIR/fault-loop.sh"'
    else:
        start = '  mkdir -p "$work/patches" "$work/mutations" "$work/tree"'
        end = '  echo "fill=$fill extracted 7 patches, 169 fault patches"'
    if text.count(start) != 1 or text.count(end) != 1:
        raise ValueError("Cannot uniquely locate the published extractor")
    program = text[text.index(start):text.index(end)]
    subprocess.run(["bash", "-eu", "-o", "pipefail", "-c", program], check=True,
                   env={**os.environ, "packet": str(packet), "TMPDIR": str(workspace), "work": str(workspace)},
                   stdout=subprocess.PIPE)
    return {path.relative_to(workspace).as_posix(): path.read_bytes()
            for folder in ["patches", "mutations"] for path in (workspace / folder).iterdir()}


def patch_ranges(original, fixtures):
    source = original.splitlines(keepends=True)
    spans = {}
    begin = 0
    section = None
    proof = None
    for line in source:
        if line == b"## 7. The code\n":
            section = 7
        elif line == b"## 8. Proofs\n":
            section = 8
        elif line == b"## 9. Verification\n":
            section = None
        elif section == 8 and line.startswith(b"#### Proof "):
            proof = line.decode().split()[2]
        elif section and line == b"```diff\n":
            member = f"patches/{len(spans) + 1:02}.diff" if section == 7 else f"mutations/{proof}.diff"
            content = fixtures[member]
            lo = begin + len(line)
            end = lo + len(content)
            if original[lo:end] != content or original[end:end+4] != b"```\n" or member in spans:
                raise ValueError(f"Archived bytes differ from historical extraction for {member}")
            spans[member] = lo, end
        begin += len(line)
    if set(spans) != set(fixtures) or len(spans) != 176:
        raise ValueError("Fixture population changed")
    return spans


def claims(original, locations, fixtures, *, path=PATH, blob=ORIGINAL):
    with (AUDIT / "files.tsv").open() as file_index:
        rows = [r for r in csv.DictReader(file_index, delimiter="\t")
                if r["snapshot"] == "baseline" and r["path"] == path]
    if len(rows) != 1 or rows[0]["git_blob"] != blob:
        raise ValueError("Original packet differs from audited baseline")
    output = io.StringIO()
    writer = csv.writer(output, delimiter="\t", lineterminator="\n")
    writer.writerow(["file_id", "start_byte", "end_byte", "class", "status", "member", "member_offset", "initial_class"])
    with gzip.open(AUDIT / "claims.tsv.gz", "rt") as inventory:
        for row in csv.DictReader(inventory, delimiter="\t"):
            if row["file_id"] != rows[0]["file_id"]:
                continue
            start, end = int(row["start_byte"]), int(row["end_byte"])
            for member, (lo, hi) in locations.items():
                if lo <= start and end <= hi:
                    offset = start-lo
                    if original[start:end] != fixtures[member][offset:offset+end-start]:
                        raise ValueError("Claim is not an exact fixture copy")
                    writer.writerow([row["file_id"], start, end, "R", "literal patch bytes", member, offset, row["class"]])
                    break
    return output.getvalue().encode()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    options = parser.parse_args()
    original = subprocess.check_output(["git", "cat-file", "blob", ORIGINAL], cwd=AUDIT)
    current = AUDIT.parents[1] / PATH
    with tempfile.TemporaryDirectory(prefix="puni-patch-inputs-") as staging:
        root = Path(staging)
        baseline = root / "packet.md"
        baseline.write_bytes(original)
        oracle = None
        for version, packet in [("baseline", baseline), ("current", current)]:
            for number in [0, 1]:
                workspace = root / f"{version}-{number}"
                for attempt in [1, 2]:
                    actual = extract(packet, workspace, number)
                    if oracle is None:
                        oracle = actual
                    if actual != oracle:
                        raise ValueError(f"Different patch bytes in {version} program {number}, run {attempt}")
        if oracle is None:
            raise ValueError("No historical extraction")
        raw = claims(original, patch_ranges(original, oracle), oracle)
    def compare_or_write(destination, encoded):
        if options.write:
            with destination.open("wb") as out, gzip.GzipFile(filename="", mode="wb", fileobj=out, mtime=0) as zipped:
                zipped.write(encoded)
        elif gzip.decompress(destination.read_bytes()) != encoded:
            raise ValueError(f"Claim ledger differs from fixture bytes: {destination.name}")
    compare_or_write(LEDGER, raw)

    project_packet = "docs/superpowers/plans/2026-09-21-batch-6/050-7-h-project-api-ports.md"
    with (AUDIT / "plan-project-port-members.tsv").open() as receipt:
        members = list(csv.DictReader(receipt, delimiter="\t"))
    blobs = {row["original_blob"] for row in members}
    if len(members) != 23 or len(blobs) != 1:
        raise ValueError("Unexpected project port fixture inventory")
    blob = blobs.pop()
    project_original = subprocess.check_output(["git", "cat-file", "blob", blob], cwd=AUDIT)
    tar_path = (AUDIT.parents[1] / project_packet).with_name("050-7-h-project-api-ports-fixtures.tar.gz")
    with tarfile.open(tar_path) as tar:
        fixtures = {entry.name: tar.extractfile(entry).read() for entry in tar if entry.isfile()}
    locations = {m["member"]: (int(m["start_byte"]), int(m["end_byte_exclusive"])) for m in members}
    if set(locations) != set(fixtures):
        raise ValueError("Unexpected project port fixture names")
    for name, (lo, hi) in locations.items():
        if project_original[lo:hi] != fixtures[name]:
            raise ValueError("Project port fixture differs from original: " + name)
    project_claims = claims(project_original, locations, fixtures, path=project_packet, blob=blob)
    compare_or_write(AUDIT / "plan-project-port-claims.tsv.gz", project_claims)
    print(f"Project API ports: {len(project_claims.splitlines())-1} original ranges in {len(fixtures)} fixtures")
    print(f"{len(oracle)} identical patches in eight runs, {sum(map(len, oracle.values()))} raw bytes, "
          f"{len(raw.splitlines())-1} original ranges; ledger SHA-256 {hashlib.sha256(raw).hexdigest()}")


if __name__ == "__main__":
    main()
