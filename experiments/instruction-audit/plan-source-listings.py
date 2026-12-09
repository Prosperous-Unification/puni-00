"""Reconstruct historical plan edits from the original fences and immutable owners."""

import argparse
import csv
import hashlib
import io
from os.path import relpath
from pathlib import Path
import re
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
# The three remaining whole-file candidates supply positional .listing inputs to shell rehearsals.
PACKET_EXTRACTORS = {
    "040-6-e6-resource-modules.md",
    "040-6-e7-per-admission-resources.md",
    "040-6-h-optimization.md",
}


def git(*args):
    return subprocess.check_output(["git", "-C", ROOT, *args])


def rows(path):
    with path.open() as source:
        return list(csv.DictReader(source, delimiter="\t"))


def replacements():
    edits = {}
    for row in rows(HERE / "fence-dispositions.tsv"):
        if row["disposition"] != "dated plan or design record" or row["match_sites"] != "1":
            continue
        path = row["path"]
        source, location = row["source_blob_locations"].rsplit(":", 1)
        if not location.startswith("1-"):
            continue
        owner = git("rev-parse", BASE + ":" + source).decode().strip()
        original = git("cat-file", "blob", owner)
        first, last = int(row["open_line"]) - 1, int(row["close_line"])
        lines = git("show", BASE + ":" + path).splitlines(keepends=True)
        if b"".join(lines[first + 1:last - 1]) != original:
            continue
        if Path(path).name in PACKET_EXTRACTORS:
            if b".listing" not in b"".join(lines) or b"re.findall" not in b"".join(lines):
                raise ValueError("Inspect packet extractor: " + path)
            continue
        if not re.fullmatch(rb"`{3}(?:ts|tsx)\r?\n", lines[first]) or lines[last - 1].strip() != b"```":
            raise ValueError("Unexpected historical fence: " + path)
        link = relpath(source, Path(path).parent)
        replacement = f"[Rehearsed source]({link}) at Git blob `{owner}`.\n".encode()
        edits.setdefault(path, []).append((first, last, source, owner, replacement))
    return edits


def replay():
    output = io.StringIO()
    report = csv.writer(output, delimiter="\t", lineterminator="\n")
    report.writerow([
        "path", "open_line", "close_line", "source", "git_blob",
        "original_bytes", "replacement_bytes", "sha256",
    ])
    for path, edits in sorted(replacements().items()):
        lines = git("show", BASE + ":" + path).splitlines(keepends=True)
        current = (ROOT / path).read_bytes()
        for first, last, source, owner, replacement in sorted(edits, reverse=True):
            block = b"".join(lines[first:last])
            body = git("cat-file", "blob", owner)
            if block.splitlines(keepends=True)[1:-1] != body.splitlines(keepends=True):
                raise ValueError("Source no longer reconstructs the complete listing: " + source)
            report.writerow([
                path, first + 1, last, source, owner, len(block), len(replacement),
                hashlib.sha256(body).hexdigest(),
            ])
            if current.count(replacement) != 1 or block in current:
                raise ValueError("Expected one source link in place of the original listing: " + source)
    return output.getvalue().encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="regenerate the audit receipt")
    args = parser.parse_args()
    evidence = replay()
    receipt = HERE / "plan-source-listings.tsv"
    if args.write:
        receipt.write_bytes(evidence)
    elif receipt.read_bytes() != evidence:
        raise ValueError("Plan listing receipt does not match the immutable sources")
    print(f"Verified {len(evidence.splitlines()) - 1} whole source listings")
