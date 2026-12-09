"""Rebuild the historical nine-change heading table from its publication and Git sources."""

import argparse
import csv
import gzip
import io
from pathlib import Path
import re
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
ARTICLE = "docs/refactoring/r1-r9-spec-inventory.md"
READER = "tools/tool-devsync/src/refactoring-spec-inventory.ts"
BEFORE = "5516d4531f7fb46f4b07be4f7a41c421fb3efc75"
AFTER = "b47da6d10d96b8477edb5f1c03432542b12f8ecb"
PUBLISHED = "0623b9fbe0ba7521aa630224b4db5eba89711d5c"


def git(*args):
    return subprocess.check_output(["git", *args], cwd=ROOT).decode()


def compare():
    original = git("show", f"{PUBLISHED}:{ARTICLE}")
    assert original == git("show", "646f8bdd175eeb6d70ae7931bf122c8c55404ec1:" + ARTICLE)
    parts = re.findall(r"^### `(.+?)`\n([\s\S]*?)(?=^##|\Z)", original, re.M)
    frozen = git("ls-tree", "--name-only", f"{BEFORE}:openspec/specs").splitlines()
    assert frozen == ["http-endpoint-port", "wbs-table-modules"]
    lines = []
    source_by_line = {}
    capabilities = set()
    for change, contents in parts:
        specs = git("ls-tree", "-r", "--name-only", BEFORE, f"openspec/changes/{change}/specs/").splitlines()
        spec, = [path for path in specs if path.endswith("/spec.md")]
        capability = Path(spec).parent.name
        capabilities.add(capability)
        identifiers = re.findall(r"^(### Requirement|#### Scenario): (.+)$", git("show", f"{BEFORE}:{spec}"), re.M)
        bullets = re.findall(r"^(  )?- `(.+?)`$", contents, re.M)
        assert identifiers == [("#### Scenario" if indent else "### Requirement", title) for indent, title in bullets]
        section = original.index(contents)
        for match in re.finditer(r"^(  )?- `(.+?)`$", contents, re.M):
            indent, title = match.groups()
            if not indent:
                parent = title
            lines.append("\t".join([change, capability, parent, title if indent else ""]))
            line = original[:section+match.start()].count("\n") + 1
            source_by_line[line] = f"openspec/changes/archive/2026-09-08-{change}/specs/{capability}/spec.md"
    assert len(parts) == 9 and len(capabilities) == 7 and not capabilities.intersection(frozen)
    assert len(lines) == 89 and len(source_by_line) == 89
    listed = subprocess.check_output(["bun", READER, "--list"], cwd=ROOT).decode().splitlines()
    assert listed == lines
    subprocess.run(["bun", READER, "--check-at", AFTER], cwd=ROOT, check=True)
    before = subprocess.run(["bun", READER, "--check-at", BEFORE], cwd=ROOT, capture_output=True)
    assert before.returncode != 0 and b"openspec/specs/authentication/spec.md" in before.stderr
    return source_by_line


def ledger():
    headings = compare()
    with (HERE / "files.tsv").open() as entries:
        ident, = [r["file_id"] for r in csv.DictReader(entries, delimiter="\t")
                  if r["snapshot"] == "baseline" and r["path"] == ARTICLE]
    stream = io.StringIO()
    records = csv.writer(stream, delimiter="\t", lineterminator="\n")
    records.writerow("file_id start_byte end_byte first_line last_line scope owner observation class initial".split())
    with gzip.open(HERE / "claims.tsv.gz", "rt") as entries:
        for r in csv.DictReader(entries, delimiter="\t"):
            line = int(r["start_line"])
            if r["file_id"] == ident and line in headings:
                assert r["start_line"] == r["end_line"]
                records.writerow([ident,r["start_byte"],r["end_byte"],line,line,"qualified",headings[line],
                                  "Original change, capability, requirement and scenario matched. Historical post-sync parentage verified.",
                                  "R",r["class"]])
    return stream.getvalue().encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    output = ledger()
    path = HERE / "sync-inventory-claims.tsv.gz"
    if args.write:
        path.write_bytes(gzip.compress(output, mtime=0))
    assert gzip.decompress(path.read_bytes()) == output
    print("89 table records, 9 archived changes, 7 capabilities; pre-sync revision refused.")
