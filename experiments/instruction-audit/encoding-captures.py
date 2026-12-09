"""Replay source-digest statements and classify their original byte ranges."""

import argparse
import base64
import csv
import gzip
import hashlib
import io
import re
import subprocess
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
EVIDENCE = Path("openspec/changes/cross-project-dependencies/evidence")
DIGEST = r"([a-f0-9]{64})"
AS_ROW = re.compile(r"- `([^`]+)` SHA-?256 `" + DIGEST + r"` as `([^`]+)` \(([^)]+)\)")
COPY_ROW = re.compile(r"- (\S+): SHA256 " + DIGEST + r"; copied byte-identical as (\S+)")
RAW_ROW = re.compile(r"- `([^`]+)`: original SHA256 `" + DIGEST +
                     r"`; NUL bytes displayed as literal `\\u0000`; original bytes retained in `([^`]+)`\.")


def blob(revision, path):
    return subprocess.check_output(["git", "-C", ROOT, "cat-file", "blob", f"{revision}:{path}"])


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def checked_listing(revision, folder, filename, sha, raw):
    carrier = folder / (filename + ".raw.base64.txt" if raw else filename)
    archive = blob(revision, carrier)
    original = base64.b64decode(b"".join(archive.split()), validate=True) if raw else archive
    if digest(original) != sha:
        raise ValueError(f"Original digest differs: {revision}:{carrier}")
    current = (ROOT / carrier).read_bytes()
    payload = base64.b64decode(b"".join(current.split()), validate=True) if raw else current
    if digest(payload) == sha:
        return carrier, True
    display = re.sub(rb"[ \t\r]+(?=\n|$)", b"", original).rstrip(b"\n") + b"\n"
    if raw or payload != display:
        raise ValueError(f"Substituted evidence in {carrier}")
    return carrier, False


def replay():
    with (ROOT / "tools/tool-devsync/fixtures/evidence-capture-revisions.tsv").open() as index:
        revisions = dict(list(csv.reader(index, delimiter="\t"))[1:])
    files = {}
    with (HERE / "files.tsv").open() as ledger:
        for file in csv.DictReader(ledger, delimiter="\t"):
            path = Path(file["path"])
            if (
                file["snapshot"] == "baseline"
                and path.name == "ENCODING.md"
                and path.parent.parent == EVIDENCE
            ):
                files[file["file_id"]] = path
    evidence = {}
    totals = Counter()
    for path in files.values():
        if path.parent.name == "task-7-slice1-capture-proofs":
            continue  # This packet records a grouped result and has no checksum list.
        revision = revisions[path.parent.name]
        for line, text in enumerate(blob(BASE, path).decode().splitlines(), 1):
            if not text.startswith("- "):
                continue
            if match := AS_ROW.fullmatch(text):
                source, sha, name, method = match.groups()
                if method not in {
                    "byte-identical",
                    "normalized readable copy; raw Base64 companion",
                    "escaped NUL; raw Base64 retained",
                }:
                    raise ValueError(method)
                raw = method != "byte-identical"
            elif match := COPY_ROW.fullmatch(text):
                source, sha, name = match.groups()
                raw = False
            elif match := RAW_ROW.fullmatch(text):
                source, sha, companion = match.groups()
                name, raw = source, True
                if companion != name + ".raw.base64.txt":
                    raise ValueError(f"Unexpected companion: {companion}")
            else:
                raise ValueError(text)
            carrier, exact = checked_listing(revision, path.parent, name, sha, raw)
            owner = f"{revision}:{carrier}"
            note = f"The recorded source {source} hashes to {sha} " + (
                "after decoding the archived Base64 companion." if raw else "in the original capture."
            )
            note += (
                " The checkout reproduces that digest." if exact
                else " The checked-in presentation changed whitespace; the original Git file still reproduces the digest."
            )
            evidence[path, line] = (owner, note)
            totals["source listings"] += 1
            totals["decoded source listings"] += int(raw)
            totals["changed direct listings"] += int(not exact)
    out = io.StringIO()
    writer = csv.writer(out, delimiter="\t", lineterminator="\n")
    writer.writerow("file_id start_byte end_byte first_line last_line scope owner observation class initial".split())
    with (HERE / "encoding-note-readings.tsv").open() as notes:
        narrative = {
            (row["file_id"], row["start_byte"], row["end_byte"]):
                (row["first_line"], row["last_line"], row["initial"])
            for row in csv.DictReader(notes, delimiter="\t")
        }
    with gzip.open(HERE / "claims.tsv.gz", "rt") as ledger:
        for row in csv.DictReader(ledger, delimiter="\t"):
            path = files.get(row["file_id"])
            if path is None:
                continue
            key = (row["file_id"], row["start_byte"], row["end_byte"])
            bounds = (row["start_line"], row["end_line"], row["class"])
            observed = evidence.get((path, int(row["start_line"])))
            if observed and bounds[0] == bounds[1]:
                writer.writerow([
                    *key, *bounds[:2], "qualified", *observed, "M", row["class"],
                ])
                totals["claim ranges"] += 1
            elif narrative.pop(key, None) != bounds:
                raise ValueError(f"Missing or misplaced reading in {path} at {bounds}")
    if narrative:
        raise ValueError("Unmatched narrative readings")
    return out.getvalue().encode(), totals


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    content, counts = replay()
    destination = HERE / "encoding-capture-readings.tsv.gz"
    if args.write:
        destination.write_bytes(gzip.compress(content, mtime=0))
    elif gzip.decompress(destination.read_bytes()) != content:
        raise ValueError("Recorded claim readings differ")
    print(dict(counts))
