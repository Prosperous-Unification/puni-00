"""Verify the lifecycle packet's exact-source locators and retained task record."""

import csv
from functools import cache
import gzip
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
SOURCE = "3fe837fddc94803d7bdc34812877513e23d7edc5"
MERGE = "c9759620b3b313a69f2a537149c5c02943b30ee4"
CHANGE = "openspec/changes/twilight-agentic-workflows/"
PLAN = CHANGE + "provider-lifecycle-tasks.md"


@cache
def git(*args):
    return subprocess.check_output(["git", "-C", ROOT, *args])


def verify():
    git("merge-base", "--is-ancestor", SOURCE, MERGE)
    git("merge-base", "--is-ancestor", MERGE, BASE)
    checked = re.compile(rb"^- \[x\] \*\*Step \d+:.*$", re.M)
    original = checked.findall(git("show", BASE + ":" + PLAN))
    if len(original) != 6 or checked.findall((ROOT / PLAN).read_bytes()) != original:
        raise ValueError("Provider lifecycle checklist changed")
    with (HERE / "files.tsv").open() as stream:
        files = {int(row["file_id"]): row for row in csv.DictReader(stream, delimiter="\t")
                 if row["snapshot"] == "baseline" and row["path"] in (PLAN, CHANGE + "provider-lifecycle-design.md")}
    counts = {key: 0 for key in files}
    exact = 0
    seen = set()
    with gzip.open(HERE / "lifecycle-packet-claims.tsv.gz", "rt") as stream:
        for row in csv.DictReader(stream, delimiter="\t"):
            key, start, end = (int(row[column]) for column in ("file_id", "start_byte", "end_byte"))
            if (key, start, end) in seen:
                raise ValueError("Duplicate lifecycle review")
            seen.add((key, start, end))
            counts[key] += 1
            if row["class"] != "R" or "@" not in row["owner"]:
                continue
            locator, bounds = row["owner"].rsplit("@", 1)
            lo, hi = map(int, bounds.split("-"))
            before = git("cat-file", "blob", files[key]["git_blob"])[start:end]
            after = git("show", locator)[lo:hi]
            if not before or before != after:
                raise ValueError("Source bytes differ at " + row["owner"])
            exact += 1
    if any(counts[k] != int(v["spans"]) for k, v in files.items()):
        raise ValueError("Missing lifecycle review")
    print(f"{sum(counts.values())} original ranges, {exact} byte-identical source ranges, six retained tasks")


if __name__ == "__main__":
    verify()
