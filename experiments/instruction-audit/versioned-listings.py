"""Compare the retained report and plan listings with their independent Git sources."""
import argparse
from collections import defaultdict
import csv
import gzip
import io
import json
import os
import re
from pathlib import Path
import subprocess
import sys
import tarfile
from tempfile import TemporaryDirectory

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
READ = "docs/superpowers/plans/read-rehearsal.py"


def git(*args):
    return subprocess.check_output(["git", "-C", ROOT, *args])



def verify_tasks(records):
    tasks = [row for row in records if row["disposition"] == "plan-document"
             and row["owner"].endswith("/tasks.md")]
    paths = [str(Path(row["owner"]).parent) for row in tasks]
    cli = ROOT / "node_modules/@fission-ai/openspec/bin/openspec.js"
    with TemporaryDirectory() as directory:
        scratch = Path(directory)
        bundle = git("archive", BASE, "openspec/config.yaml", "openspec/schemas", *paths)
        with tarfile.open(fileobj=io.BytesIO(bundle)) as archive:
            archive.extractall(scratch, filter="data")
        env = {**os.environ, "HOME": directory, "OPENSPEC_TELEMETRY": "0"}
        for row in tasks:
            owner = scratch / row["owner"]
            change = owner.parent.name
            command = ["bun", cli, "instructions", "apply", "--change", change, "--json"]
            def apply_instructions():
                return json.loads(subprocess.check_output(command, cwd=scratch, env=env))
            baseline = apply_instructions()
            pin = row["revision"] + ":" + row["owner"]
            owner.write_bytes(git("cat-file", "blob", pin))
            original = apply_instructions()
            owner.write_bytes(subprocess.check_output([sys.executable, READ, "--document", pin], cwd=ROOT))
            if apply_instructions() != original:
                raise ValueError("Recovered file changed OpenSpec's apply instructions for " + change)
            print(change, "historical", original["progress"], "baseline", baseline["progress"])


def review():
    by_id = {}
    with (HERE / "files.tsv").open() as f:
        for row in csv.DictReader(f, delimiter="\t"):
            if row["snapshot"] == "baseline":
                by_id[row["path"]] = row["file_id"]
    owners = defaultdict(list)
    with (HERE / "versioned-listings.tsv").open() as f:
        for row in csv.DictReader(f, delimiter="\t"):
            owners[row["plan"]].append(row)
    verify_tasks(row for records in owners.values() for row in records)
    ranges = defaultdict(list)
    for path, records in owners.items():
        historical = git("cat-file", "blob", f"{BASE}:{path}").splitlines(keepends=True)
        current = (ROOT / path).read_bytes()
        for row in records:
            first, last = int(row["first_line"]), int(row["last_line"])
            full = b"".join(historical[first-1:last])
            body = b"".join(historical[first:last-1])
            lo = sum(map(len, historical[:first]))
            pin = row["revision"] + ":" + row["owner"]
            if git("rev-parse", pin).decode().strip() != row["git_blob"] or git("cat-file", "blob", pin) != body:
                raise ValueError("The historical owner must reproduce the entire fence: " + pin)
            git("merge-base", "--is-ancestor", row["revision"], BASE)
            kind = row["disposition"]
            if kind == "plan-document":
                args = [READ, "--document", pin]
                command = ("```sh\npython3 " + " ".join(args) + "\n```").encode()
                if current.count(command) != 1 or full in current:
                    raise ValueError("Missing or ambiguous reader: " + path)
                actual = subprocess.check_output([sys.executable, *args], cwd=ROOT)
            elif kind == "checksum-manifest":
                actual = (ROOT / row["owner"]).read_bytes()
                link = Path(row["owner"]).relative_to(Path(path).parent).as_posix()
                if f"]({link})".encode() not in current or full in current:
                    raise ValueError("Missing checksum reference: " + path)
                commands = re.findall(rb"`python3 (check-source-manifest\.py) (authority(?:-round1)?|solver-wire)`", current)
                if len(commands) != 1:
                    raise ValueError("Expected a single manifest replay in " + path)
                script, capture = (v.decode() for v in commands[0])
                subprocess.run([sys.executable, script, capture], cwd=(ROOT / path).parent, check=True)
            elif kind == "embedded-capture":
                if current.count(full) != 1:
                    raise ValueError("The retained historical capture differs: " + path)
                actual = body
            else:
                raise ValueError("Unknown listing role: " + kind)
            if len(body) != int(row["bytes"]) or actual != body:
                raise ValueError("Reader did not recover the exact listing: " + path)
            ranges[by_id[path]].append((lo, lo+len(body), row))
    stream = io.StringIO()
    writer = csv.writer(stream, delimiter="\t", lineterminator="\n")
    writer.writerow("file_id start_byte end_byte first_line last_line scope owner observation class initial".split())
    with gzip.open(HERE / "claims.tsv.gz", "rt") as claims:
        for span in csv.DictReader(claims, delimiter="\t"):
            for start, end, row in ranges.get(span["file_id"], ()):
                lo, hi = int(span["start_byte"]), int(span["end_byte"])
                if start <= lo and hi <= end:
                    if row["disposition"] == "checksum-manifest":
                        observation = "Matches the canonical checksum manifest; its complete historical input set is replayable."
                    elif row["disposition"] == "embedded-capture":
                        observation = "Identical retained JSON observation. Source identity alone does not verify the live system."
                    else:
                        observation = "The published reader reproduces this original file range."
                    writer.writerow([span["file_id"],lo,hi,span["start_line"],span["end_line"],"qualified",
                                     row["revision"]+":"+row["owner"],f"{observation} Owner bytes {lo-start}..{hi-start}.","R",span["class"]])
    return stream.getvalue().encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    content = review()
    file = HERE / "versioned-listing-claims.tsv.gz"
    if args.write:
        file.write_bytes(gzip.compress(content, mtime=0))
    elif gzip.decompress(file.read_bytes()) != content:
        raise ValueError("Versioned listing claim evidence differs")
    print(f"{len(content.splitlines())-1} complete ranges matched")
