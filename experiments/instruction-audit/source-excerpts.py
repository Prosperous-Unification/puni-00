"""Verify whole source excerpts against both paths in the original audited commit."""
import argparse
import csv
from functools import cache
from hashlib import sha256
from pathlib import Path
import subprocess

STUDY = Path(__file__).resolve().parent
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"


@cache
def original(path):
    return subprocess.check_output(["git", "-C", STUDY, "cat-file", "blob", f"{BASE}:{path}"])


def excerpt(path, start, end):
    body = original(path)
    low, high = int(start), int(end)
    if not 0 <= low < high <= len(body):
        raise ValueError(f"Range exceeds {path}: {low}..{high}")
    return body[low:high]


def verify(path):
    with (STUDY / "files.tsv").open() as inventory:
        paths = {r["file_id"]: r["path"] for r in csv.DictReader(inventory, delimiter="\t")
                 if r["snapshot"] == "baseline"}
    with path.open() as stream:
        rows = list(csv.DictReader(stream, delimiter="\t"))
    if not rows:
        raise ValueError("Empty source excerpt ledger")
    for row in rows:
        document = paths[row["file_id"]]
        quoted = excerpt(document, row["start_byte"], row["end_byte"])
        source = row["source"]
        if source == document or quoted != excerpt(source, row["source_start_byte"], row["source_end_byte"]):
            raise ValueError(f"Excerpt differs between {document} and {source}")
        if sha256(quoted).hexdigest() != row["sha256"]:
            raise ValueError(f"Excerpt digest differs for {document}")
    print(f"{len(rows)} verified excerpts in {len({r['file_id'] for r in rows})} documents and records")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ledger", type=Path, nargs="?", default=STUDY / "source-excerpts.tsv")
    verify(parser.parse_args().ledger)
