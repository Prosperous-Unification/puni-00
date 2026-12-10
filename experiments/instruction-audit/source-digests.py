"""Check complete Markdown path/digest claims against the frozen tree and the commit that added the row."""

import argparse
from collections import defaultdict
import csv
from functools import cache
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import sqlite3
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
PATH = r"(?P<path>[A-Za-z0-9_.@/-]+\.[-a-zA-Z0-9]+)"
DIGEST = r"(?P<digest>[a-f0-9]{64})"
PATTERNS = [re.compile(pattern) for pattern in [
    rf"\|\s*`?{PATH}`?\s*\|\s*`?{DIGEST}`?\s*\|",
    rf"\|\s*`?{PATH}`?\s*\|\s*(?P<size>0|[1-9][0-9]*|[1-9][0-9]{{0,2}}(?:,[0-9]{{3}})+)\s*\|\s*`?{DIGEST}`?\s*\|",
    rf"{DIGEST}[ \t]{{1,2}}[*]?{PATH}",
    rf'"{PATH}"\s*:\s*"{DIGEST}",?',
    rf"[-*] `?{PATH}`?\s*[:=]\s*`?{DIGEST}`?\.?",
]]
DASH = "apps/twilight-structure/twilight-dash/cli"
OBS = "openspec/changes/observability-environment-parity"
REG = "openspec/changes/registry-policy-journal-foundation"


def git(*args):
    return subprocess.check_output(["git", "-C", ROOT, *args])


@cache
def file_identity(revision, path, prefix_bytes=None):
    raw = subprocess.run(["git", "-C", ROOT, "cat-file", "blob", f"{revision}:{path}"],
                         capture_output=True)
    if raw.returncode:
        return None
    body = raw.stdout if prefix_bytes is None else raw.stdout[:prefix_bytes]
    return len(body), hashlib.sha256(body).hexdigest()


@cache
def report_lines(report):
    return git("cat-file", "blob", f"{BASE}:{report}").decode().splitlines()


def recorded_size(report, line, value):
    lines = report_lines(report)
    start = line - 1
    while start > 0 and lines[start - 1].startswith("|"):
        start -= 1
    headings = [cell.strip().lower().replace("-", "") for cell in lines[start].strip("|").split("|")]
    if headings[1:] == ["bytes", "sha256"]:
        return int(value.replace(",", "")), False
    if headings[1:] == ["prefix bytes", "prefix sha256"]:
        return int(value.replace(",", "")), True
    return None


def authors(report, lines):
    ranges = []
    for line in sorted(set(lines)):
        if ranges and ranges[-1][1] == line - 1:
            ranges[-1][1] = line
        else:
            ranges.append([line, line])
    flags = [arg for lo, hi in ranges for arg in ("-L", f"{lo},{hi}")]
    source = git("blame", "--line-porcelain", *flags, BASE, "--", report)
    return {int(line): sha.decode() for sha, line in re.findall(rb"(?m)^([a-f0-9]{40}) \d+ (\d+)(?: \d+)?$", source)}


def verify_readers(lookup):
    # Compare all ordered output pairs, including the intermediate checksums.
    for name, start, count in [("diagnosis", 2968, 8), ("image-identity", 3253, 8), ("platform", 3366, 5)]:
        raw = subprocess.check_output(["bash", ROOT / OBS / "evidence/source-sha256.sh", name], cwd=ROOT)
        printed = [(path, digest) for digest, path in (line.split("  ") for line in raw.decode().splitlines())]
        assert printed == [lookup[(f"{OBS}/verify.md", line)] for line in range(start, start + count)]
    expected = dict(lookup[(f"{REG}/verify.md", n)] for n in range(15, 20))
    for name in ["failure-proofs.json", "recovery-failure-proofs.json"]:
        assert json.loads((ROOT / REG / "evidence" / name).read_bytes())["sourcePins"] == expected
    for n in range(334, 337):
        path, digest = lookup[("openspec/changes/dash-activation-relocation/verify.md", n)]
        assert hashlib.sha256((ROOT / DASH / "fixtures/activation" / path).read_bytes()).hexdigest() == digest


def registry_observations(db, writer):
    folder = ROOT / REG / "evidence"
    report = f"{REG}/verify.md"
    raw = git("cat-file", "blob", f"{BASE}:{report}").decode().splitlines()
    first = next(line for line, text in enumerate(raw, 1) if text.startswith("| P01 safe counts"))
    rows = subprocess.check_output(["jq", "-er", "-f", folder / "fault-observations.jq",
                                    folder / "failure-proofs.json"]).decode().splitlines()
    if len(rows) != 84 or raw[first+82].split("|")[1].strip() != "C02 argument count":
        raise ValueError("Foundation proof roster differs from the frozen report")
    for index, output in enumerate(rows):
        name, file, test, status = output.split("\t")
        line = first + index
        cells = [c.strip().strip("`") for c in raw[line-1].strip("|").split("|")]
        assert cells == [name, file, test, f"Named test failed; exit {status}"]
        spans = db.execute("""select f.id,c.start_byte,c.end_byte,c.first_line,c.last_line,c.initial_class
            from files f join claims c on c.file_id=f.id where f.snapshot='baseline' and f.path=?
            and c.first_line=? and c.last_line=? order by c.start_byte""", (report, line, line)).fetchall()
        if not spans:
            raise ValueError(f"Missing original claim for {name}")
        for file_id, low, high, first_line, last_line, initial in spans:
            writer.writerow([file_id,low,high,first_line,last_line,"qualified",
                             f"{REG}/evidence/failure-proofs.json#/faults/{index}",
                             f"{name}: the file, first named failure and exit status match the recorded JSON observation. No original fault run inferred.",
                             "R",initial])


def review(db):
    paths = [p.decode() for p in git("ls-tree", "-r", "--name-only", "-z", BASE).split(b"\0") if p]
    paths_by_name = defaultdict(list)
    for path in paths:
        paths_by_name[Path(path).name].append(path)
    exact_paths = set(paths)
    by_report = defaultdict(list)
    for file_id, report, lo, hi, first, last, initial, wording in db.execute(
        """select f.id, f.path, c.start_byte, c.end_byte, c.first_line, c.last_line, c.initial_class, c.wording
        from claims c join files f on f.id=c.file_id where f.snapshot='baseline' and f.path like '%.md'
        and length(c.wording)>=64 order by f.id,c.start_byte"""):
        for pattern in PATTERNS:
            m = pattern.fullmatch(wording.strip())
            if m:
                size = m.groupdict().get("size")
                measurement = recorded_size(report, first, size) if size else (None, False)
                if measurement is not None:
                    by_report[report].append((file_id, lo, hi, first, last, initial, m["path"], m["digest"], *measurement))
                break
    output = io.StringIO()
    writer = csv.writer(output, delimiter="\t", lineterminator="\n")
    writer.writerow("file_id start_byte end_byte first_line last_line scope owner observation class initial".split())
    lookup = {}
    for report, spans in by_report.items():
        commits = authors(report, [row[3] for row in spans])
        for file_id, lo, hi, first, last, initial, name, digest, size, prefix in spans:
            lookup[report, first] = (name, digest)
            candidates = [name] if name in exact_paths else [
                path for path in paths_by_name[Path(name).name] if path.endswith("/" + name)]
            source = commits[first]
            owner = None
            for revision in dict.fromkeys([source, BASE]):
                for path in candidates:
                    identity = file_identity(revision, path, size if prefix else None)
                    if identity and identity[1] == digest and (size is None or identity[0] == size):
                        owner = revision + ":" + path
                        break
                if owner:
                    break
            if size is None:
                detail = (f"SHA-256 {digest} reproduced from the named Git blob."
                          if owner else f"Records {name} and SHA-256 {digest}. The introducing and baseline trees did not reproduce that pin for a located path.")
            else:
                extent = "prefix" if prefix else "file"
                detail = (f"{size} {extent} bytes and SHA-256 {digest} reproduced from the Git blob."
                          if owner else f"Recorded {extent} size {size} and SHA-256 {digest} for {name}. No complete match found in the introducing or baseline tree.")
            writer.writerow([file_id,lo,hi,first,last,"qualified" if owner else "partial",owner or report,detail,"M",initial])
    producer = f"{DASH}/fixtures/activation/produce-v10.ts.in"
    report = "openspec/changes/dash-activation-relocation/verify.md"
    original = git("cat-file", "blob", f"{BASE}:{report}")
    body = (ROOT / producer).read_bytes()
    if original.count(body) != 1:
        raise ValueError("Runnable producer differs from the archived listing")
    offset = original.index(body)
    for file_id, lo, hi, first, last, initial in db.execute(
        """select f.id, c.start_byte, c.end_byte, c.first_line, c.last_line, c.initial_class
        from files f join claims c on c.file_id=f.id where f.snapshot='baseline' and f.path=?
        and c.start_byte>=? and c.end_byte<=? order by c.start_byte""", (report, offset, offset + len(body))):
        assert original[lo:hi] == body[lo-offset:hi-offset]
        writer.writerow([file_id,lo,hi,first,last,"qualified",producer,
                         f"Exact bytes {lo-offset}..{hi-offset} in the executable historical fixture producer.","R",initial])
    verify_readers(lookup)
    registry_observations(db, writer)
    return output.getvalue().encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("inventory", type=Path)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    with sqlite3.connect(args.inventory.resolve().as_uri() + "?mode=ro", uri=True) as db:
        rows = review(db)
    ledger = HERE / "source-digest-claims.tsv.gz"
    if args.write:
        ledger.write_bytes(gzip.compress(rows, mtime=0))
    elif gzip.decompress(ledger.read_bytes()) != rows:
        raise ValueError("Recorded source-digest claims differ")
    qualified = rows.count(b"\tqualified\t")
    print(f"{len(rows.splitlines())-1} claims, {qualified} with reproduced bytes or structured observations")
