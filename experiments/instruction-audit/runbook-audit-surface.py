"""Inventory local program spellings, option tokens and stated exits in operational runbooks."""

import argparse
from collections import defaultdict
import csv
import gzip
from hashlib import sha256
import io
import json
from pathlib import Path
import re
import subprocess

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
SCOPE = re.compile(r"docs/(?:runbook[^/]*\.md|runbooks/.+\.md)\Z")
PROGRAM = re.compile(rb"(?<![\w.-])(?:[\w./-]*[\w-]+-cli\.(?:ts|js)|(?:[\w./-]+/)?bin/[a-zA-Z0-9_.-]+\.sh)\b")
OPTION = re.compile(rb"(?<![\w-])--[a-zA-Z][a-zA-Z0-9-]*\b")
EXIT = re.compile(rb"\bexit(?:s|ed| code| status)?\s*(?:with\s+)?`?(?:\d{1,3}|zero|nonzero|non-zero)\b", re.I)
TABLE = re.compile(rb"^\|\s*(\d+)\s*\|\s*`([a-z_]+)`")
BASE_ID = {r["path"]: r["file_id"] for r in csv.DictReader((HERE/"files.tsv").read_text().splitlines(), delimiter="\t") if r["snapshot"] == "baseline"}


def git(*args):
    return subprocess.check_output(["git", "-C", REPO, *args])


def render(capture, check_live):
    stored = HERE / "runbook-audit-working.json.gz"
    tracked = set(git("ls-tree", "-r", "--name-only", BASE).decode().splitlines())
    live_paths = {str(p.relative_to(REPO)) for p in (REPO/"docs").rglob("*.md") if SCOPE.fullmatch(str(p.relative_to(REPO)))}
    docs = sorted({p for p in tracked if SCOPE.fullmatch(p)} | live_paths)
    if capture:
        observed = {}
        for path in docs:
            base = git("show", BASE+":"+path) if path in tracked else None
            working = (REPO/path).read_bytes() if (REPO/path).is_file() else None
            if base != working:
                observed[path] = working.decode() if working is not None else None
        stored.write_bytes(gzip.compress(json.dumps(observed, sort_keys=True, ensure_ascii=False).encode(), mtime=0))
    else:
        observed = json.loads(gzip.decompress(stored.read_bytes()))
    docs = sorted({p for p in tracked if SCOPE.fullmatch(p)} | set(observed))
    if check_live and live_paths != {p for p in docs if p not in observed or observed[p] is not None}:
        raise ValueError("Reviewed working runbook population differs")
    by_base = defaultdict(list)
    for path in tracked:
        if path.startswith(("apps/", "libs/", "tools/", "bin/")):
            by_base[path.rsplit("/", 1)[-1]].append(path)
    versions = []
    tokens = []
    locations = []
    for path in docs:
        base = git("show", BASE+":"+path) if path in tracked else None
        current = (observed[path].encode() if observed[path] is not None else None) if path in observed else base
        if check_live and current != ((REPO/path).read_bytes() if (REPO/path).is_file() else None):
            raise ValueError(f"Reviewed working version differs: {path}")
        versions.append([BASE_ID.get(path, ""), path, len(base or b""), sha256(base).hexdigest() if base is not None else "",
                         len(current or b""), sha256(current).hexdigest() if current is not None else ""])
        snapshots = [("baseline",base)] if base is not None else []
        if current is not None and current != base:
            snapshots.append(("working", current))
        for snapshot,body in snapshots:
            offset = 0
            pending_owner = ""
            for lineno, line in enumerate(body.splitlines(keepends=True), 1):
                programs = {}
                for m in PROGRAM.finditer(line):
                    ref = m[0].decode()
                    if ref in tracked:
                        owner, status = ref, "exact-repo-path"
                    else:
                        choices = by_base.get(ref.rsplit("/", 1)[-1], [])
                        owner = choices[0] if len(choices)==1 else ""
                        status = "unique-basename-candidate" if owner else "no-unique-repo-owner"
                    programs[m.start()] = owner
                    tokens.append([BASE_ID.get(path,""), path, snapshot, lineno, offset+m.start(), offset+m.end(), "program", ref, status, owner])
                last = pending_owner
                for m in OPTION.finditer(line):
                    preceding = [position for position in programs if position < m.start()]
                    anchor = programs[max(preceding)] if preceding else last
                    tokens.append([BASE_ID.get(path,""), path, snapshot, lineno, offset+m.start(), offset+m.end(), "option", m[0].decode(),
                                   "nearby-program-only" if anchor else "unassigned", anchor])
                if programs:
                    last = programs[max(programs)]
                pending_owner = last if line.rstrip().endswith(b"\\") else ""
                for m in EXIT.finditer(line):
                    locations.append([BASE_ID.get(path,""),path,snapshot,lineno,offset+m.start(),offset+m.end(),m[0].decode()])
                m = TABLE.match(line)
                if m:
                    locations.append([BASE_ID.get(path,""),path,snapshot,lineno,offset+m.start(1),offset+m.end(1),m[1].decode()+"/"+m[2].decode()])
                offset += len(line)
    def tsv(header, rows):
        out = io.StringIO()
        writer = csv.writer(out, delimiter="\t", lineterminator="\n")
        writer.writerow(header.split())
        writer.writerows(rows)
        return out.getvalue().encode()
    return {
        "files.tsv":tsv("file_id path baseline_bytes baseline_sha256 working_bytes working_sha256",versions),
        "commands.tsv.gz":tsv("file_id path snapshot line start_byte end_byte kind spelling status owner",tokens),
        "exits.tsv":tsv("file_id path snapshot line start_byte end_byte expression",locations)
    }


def verify_reviews():
    runbook_ids = {file_id for path, file_id in BASE_ID.items() if SCOPE.fullmatch(path)}
    with gzip.open(HERE/"claims.tsv.gz", "rt") as stream:
        original = {(r["file_id"], r["start_byte"], r["end_byte"]): r
                    for r in csv.DictReader(stream, delimiter="\t") if r["file_id"] in runbook_ids}
    sources = {}
    def source(path):
        if path not in sources:
            sources[path] = git("show", BASE+":"+path)
        return sources[path]
    for suffix in ["claims.tsv.gz", "findings.tsv"]:
        path = HERE/("runbook-audit-"+suffix)
        with (gzip.open(path, "rt") if suffix.endswith(".gz") else path.open()) as stream:
            reviewed = list(csv.DictReader(stream, delimiter="\t"))
        seen = set()
        for row in reviewed:
            key = (row["file_id"], row["start_byte"], row["end_byte"])
            if BASE_ID[row["path"]] != key[0] or not SCOPE.fullmatch(row["path"]):
                raise ValueError(f"Wrong runbook ID in {key}")
            start, end = map(int, key[1:])
            body = source(row["path"])
            if not 0 <= start < end <= len(body) or key in seen:
                raise ValueError(f"Invalid or repeated byte interval {key}")
            seen.add(key)
            if "initial_class" in row:
                claim = original[key]
                lines = claim["start_line"] if claim["start_line"] == claim["end_line"] else claim["start_line"]+"-"+claim["end_line"]
                if row["initial_class"] != claim["class"] or row["lines"] != lines:
                    raise ValueError(f"Original class or line interval differs at {key}")
            for owner in row["owners"].split(";"):
                owner_path, number = owner.rsplit(":", 1)
                if not 0 < int(number) <= len(source(owner_path).splitlines()):
                    raise ValueError(f"Unresolvable owner {owner} at {key}")
        print(f"{path.name}: {len(seen)} original byte intervals")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write",action="store_true")
    parser.add_argument("--capture-working", action="store_true")
    parser.add_argument("--check-live", action="store_true")
    args = parser.parse_args()
    if args.capture_working and not args.write:
        parser.error("--capture-working requires --write")
    verify_reviews()
    for suffix, contents in render(args.capture_working, args.check_live).items():
        p = HERE/("runbook-audit-"+suffix)
        packed = suffix.endswith(".gz")
        if args.write:
            p.write_bytes(gzip.compress(contents,mtime=0) if packed else contents)
        elif (gzip.decompress(p.read_bytes()) if packed else p.read_bytes()) != contents:
            raise SystemExit(f"Runbook receipt differs: {p.name}")
        print(f"{p.name}: {len(contents.splitlines())-1}")
