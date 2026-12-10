"""Locate exact implementation paths and literal test names cited in baseline task files."""

from collections import defaultdict
import argparse
import csv
import gzip
import io
from pathlib import Path
import re
import subprocess

BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
TITLES = re.compile(rb"""^\s*(?:it|test)(?:\.serial|\.concurrent)?\(\s*(["'])([^\\\n]{20,300}?)\1\s*,""")
QUOTED = re.compile(rb"`([^`\n]{1,512})`")
TEST_QUOTED = re.compile(rb"""(?<=["`])([^"`\n]{20,300})(?=["`])""")
EXTENSIONS = (".ts", ".tsx", ".js", ".mjs", ".sh", ".yml", ".yaml", ".py", ".sql", ".json", ".rs", ".go")
PACKAGES = ("apps/", "libs/", "tools/", "bin/", ".github/", "packages/")


def git(*args):
    return subprocess.check_output(["git", "-C", REPO, *args])


def build():
    paths = set(git("ls-tree", "-r", "--name-only", BASE).decode().splitlines())
    test_paths = defaultdict(list)
    for path in paths:
        if path.startswith(PACKAGES) and re.search(r"\.(test|spec)\.[jt]sx?$", path):
            test_paths[path.rsplit("/", 1)[-1]].append(path)
    grep = git("grep", "-InE", r"""^[[:space:]]*(it|test)(\.(serial|concurrent))?\([[:space:]]*["']""",
               BASE, "--", "*.test.ts", "*.test.tsx", "*.test.js", "*.spec.ts", "*.spec.tsx", "*.spec.js")
    by_title = defaultdict(set)
    for row in grep.splitlines():
        _, path, number, line = row.split(b":", 3)
        match = TITLES.search(line)
        if match:
            by_title[match[2]].add((path.decode(), int(number)))
    out = io.StringIO()
    writer = csv.writer(out, delimiter="\t", lineterminator="\n")
    writer.writerow(["file_id", "start_byte", "end_byte", "kind", "owner", "owner_line"])
    inventory = csv.DictReader((HERE / "files.tsv").read_text().splitlines(), delimiter="\t")
    for file in inventory:
        if file["snapshot"] != "baseline" or not re.fullmatch(r"openspec/changes/[^/]+/tasks.md", file["path"]):
            continue
        body = git("cat-file", "blob", file["git_blob"])
        claims = []
        for match in QUOTED.finditer(body):
            value = match[1].decode()
            if value in paths and value.startswith(PACKAGES) and value.endswith(EXTENSIONS):
                kind = "test-path" if re.search(r"\.(test|spec)\.[^/]+$", value) else "source-path"
                claims.append((match.start(1), match.end(1), kind, value, ""))
            elif len(test_paths.get(value, [])) == 1:
                claims.append((match.start(1), match.end(1), "unique-test-filename", test_paths[value][0], ""))
        for match in TEST_QUOTED.finditer(body):
            owners = by_title.get(match[1], set())
            if len(owners) == 1 and body[match.start(1)-1] == body[match.end(1)]:
                owner, number = next(iter(owners))
                claims.append((match.start(1), match.end(1), "unique-literal-test-title", owner, number))
        for claim in sorted(claims):
            writer.writerow([file["file_id"], *claim])
    return out.getvalue().encode()


def verify_readings():
    claims = csv.DictReader(gzip.open(HERE / "task-review-claims.tsv.gz", "rt"), delimiter="\t")
    inventory = {f["file_id"]: f for f in csv.DictReader((HERE / "files.tsv").read_text().splitlines(), delimiter="\t")
                 if f["snapshot"] == "baseline" and re.fullmatch(r"openspec/changes/[^/]+/tasks.md", f["path"])}
    spans = {(c["file_id"], c["start_byte"], c["end_byte"]): c
             for c in csv.DictReader(gzip.open(HERE / "claims.tsv.gz", "rt"), delimiter="\t")
             if c["file_id"] in inventory}
    seen = set()
    owner_lines = {}
    unknown = sum(c["class"] == "U" for c in spans.values())
    for reading in claims:
        key = (reading["file_id"], reading["start_byte"], reading["end_byte"])
        source = spans[key]
        if key in seen or inventory[key[0]]["path"] != reading["path"] or reading["initial_class"] != source["class"]:
            raise ValueError(f"Invalid or duplicate task reading {key}")
        if reading["lines"] != f'{source["start_line"]}-{source["end_line"]}' or reading["class"] not in ("M", "J", "R"):
            raise ValueError(f"Task reading does not identify its original claim: {key}")
        for locator in reading["owners"].split(";"):
            owner, number = locator.rsplit(":", 1)
            if owner not in owner_lines:
                owner_lines[owner] = len(git("show", f"{BASE}:{owner}").splitlines())
            if not 1 <= int(number) <= owner_lines[owner]:
                raise ValueError(f"Task reading owner outside baseline: {locator}")
        seen.add(key)
    remaining = unknown - sum(spans[key]["class"] == "U" for key in seen)
    return len(seen), remaining


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    target = HERE / "task-review-links.tsv.gz"
    expected = build()
    if args.write:
        target.write_bytes(gzip.compress(expected, mtime=0))
    elif gzip.decompress(target.read_bytes()) != expected:
        raise SystemExit("Task reference receipt differs")
    count, remaining = verify_readings()
    print(f"{len(expected.splitlines())-1} code/test references; {count} whole-span readings; "
          f"{remaining} initial U outside these readings")
