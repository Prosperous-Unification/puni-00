"""Verify the historical source-node collector pairs from retained bytes, without running them."""
import argparse
import csv
import gzip
import io
import json
import re
import shutil
import tempfile
from hashlib import sha256
from pathlib import Path

AUDIT = Path(__file__).resolve().parent
ROOT = AUDIT.parents[1]
if not __debug__:
    raise RuntimeError("Run this evidence verifier with Python assertions enabled")
FOLDER = ROOT / "openspec/changes/cross-project-dependencies/evidence/source-node-collector"


def sha(body):
    return sha256(body).hexdigest()


def check_result(stderr, selected, restored):
    outcome = "pass" if restored else "fail"
    hits = re.findall(r"^\((pass|fail)\) (.+?)(?: \[[^\n]*\])?$", stderr, re.M)
    if hits != [(outcome, selected)]:
        raise ValueError(f"Expected exactly one {outcome} for {selected}, got {hits}")
    for label, expected in (("pass", int(restored)), ("fail", int(not restored))):
        counts = re.findall(r"^\s*(\d+) " + label + r"$", stderr, re.M)
        if counts != [str(expected)]:
            raise ValueError(f"Wrong {label} totals for {selected}: {counts}")


def verify(folder):
    manifest = json.loads((folder / "artifact-index.json").read_bytes())
    assert manifest["format"] == "source-node-collector-evidence"
    files = {}
    for entry in manifest["entries"]:
        name = entry["file"]
        assert re.fullmatch(r"\d{4}\.txt", name) and name not in files
        body = (folder / name).read_bytes()
        assert (len(body), sha(body)) == (entry["bytes"], entry["sha256"]), name
        files[name] = body
    epoch = [e for e in manifest["entries"] if e["epoch"] == "proof-v2-precomment"]
    list_entry, = (e for e in epoch if e["sha256"] == manifest["actualFreezeSha256"])
    base = Path(list_entry["originalPath"]).parent
    archive = {str(Path(e["originalPath"]).relative_to(base)): e for e in epoch}
    assert len(archive) == len(epoch)

    def read(name):
        return files[archive[name]["file"]]

    listing = {}
    for line in files[list_entry["file"]].decode().splitlines():
        digest, name = line.split("  ", 1)
        assert name not in listing and sha(read(name)) == digest, name
        listing[name] = digest
    assert set(listing) == archive.keys() - {"actual-freeze.sha256"}
    freeze = json.loads(read("actual-freeze.json"))
    indexed = {e["path"] for e in freeze["files"]}
    assert indexed == listing.keys() - {"actual-freeze.json"}
    assert len(indexed) == len(freeze["files"])
    for entry in freeze["files"]:
        assert len(read(entry["path"])) == entry["bytes"]
        assert listing[entry["path"]] == entry["sha256"]
    assert freeze["sourcePacketSha256"] == manifest["sourcePacketSha256"] == sha(read("packet.json"))
    packet = json.loads(read("packet.json"))
    for field, count in (
        ("pins", "allCurrentPinsExact"),
        ("saved", "allSavedPinsExact"),
        ("controls", "allControlPinsExact"),
    ):
        assert len(packet[field]) == freeze[count]
    census = json.loads(read(freeze["actualOriginalPIDCensus"]))
    assert sha(read(freeze["actualOriginalPIDCensus"])) == freeze["censusSha256"]
    pids = {entry["custody"]: entry["pid"] for entry in census["entries"]}
    assert len(set(pids.values())) == len(pids) == len(census["entries"]) == census["observedAbsent"]
    assert all(entry["probe"] == "ESRCH" for entry in census["entries"])
    assert set(pids) == {n for n in indexed if n.endswith(".custody.json")}
    phases = {}
    owners = {}
    for name, pid in pids.items():
        custody = json.loads(read(name))
        key, phase = custody["selected"], custody["phase"]
        assert name == f"{key}.{phase}.custody.json" and phase in {"omitted", "restored"}
        restored = phase == "restored"
        assert custody["childPid"] == pid and custody["childExit"] == int(not restored)
        assert custody["childSignal"] is None and custody["originalExitAndBothEOF"] is True
        for stream in ("stdout", "stderr"):
            log = f"{key}.{phase}.{stream}.log.txt"
            payload = read(log)
            assert len(payload) == custody[stream + "Bytes"]
            assert sha(payload) == custody[stream + "Sha256"]
            owners[archive[log]["file"]] = (archive[name]["file"], stream, phase)
        stdout = read(f"{key}.{phase}.stdout.log.txt")
        stderr = read(f"{key}.{phase}.stderr.log.txt").decode()
        assert stdout == b"bun test v1.4.4 (38afee6c8)\n"
        check_result(stderr, custody["test"], restored)
        phases.setdefault(key, {})[phase] = custody["test"]
    assert len(phases) == freeze["pairs"] and len(pids) == freeze["originalPhases"]
    for matched in phases.values():
        assert set(matched) == {"restored","omitted"} and len(set(matched.values())) == 1
    return owners, {
        "archive_bodies": len(epoch),
        "listed": len(listing),
        "frozen": len(indexed),
        "pairs": len(phases),
        "phases": len(pids),
        "streams": len(owners),
    }


def review(owners):
    with (AUDIT / "files.tsv").open() as catalog:
        selected = {
            row["file_id"]: Path(row["path"]).name
            for row in csv.DictReader(catalog, delimiter="\t")
            if row["snapshot"] == "baseline" and Path(row["path"]).parent == FOLDER.relative_to(ROOT)
            and Path(row["path"]).name in owners
        }
    output = io.StringIO()
    write = csv.writer(output, delimiter="\t", lineterminator="\n")
    write.writerow((
        "file_id", "start_byte", "end_byte", "first_line", "last_line",
        "scope", "owner", "observation", "class", "initial",
    ))
    summary = re.compile(r"^(?:\d+ (?:pass|fail|filtered out|skip|expect\(\) calls)|Ran 1 test across 1 file\. \[[\d.]+(?:ms|s)\])$")
    with gzip.open(AUDIT / "claims.tsv.gz", "rt") as raw:
        spans = csv.reader(raw, delimiter="\t")
        next(spans)
        for file_id, first, last, start, end, prior, *_ in spans:
            if file_id not in selected or prior != "U":
                continue
            filename = selected[file_id]
            custody, stream, phase = owners[filename]
            body = (FOLDER / filename).read_bytes()
            piece = body[int(start):int(end)].decode().strip()
            if stream == "stdout" and piece == "bun test v1.4.4 (38afee6c8)":
                reading = "Exact retained Bun banner on the original stdout stream."
            elif stream == "stderr" and piece and all(summary.fullmatch(line.strip()) for line in piece.splitlines() if line.strip()):
                reading = "Historical Bun summary fields on the stderr stream with the recorded test name and exit."
            else:
                continue
            write.writerow((
                file_id, start, end, first, last, "qualified",
                str(FOLDER.relative_to(ROOT) / custody), phase + ": " + reading, "X", prior,
            ))
    return output.getvalue().encode()


def controls(folder):
    with tempfile.TemporaryDirectory() as temp:
        scratch = Path(temp) / "archive"
        shutil.copytree(folder, scratch)
        sample = scratch / "0002.txt"
        baseline = sample.read_bytes()
        sample.write_bytes(baseline.replace(b"38afee6c8", b"38afee6c7"))
        try:
            verify(scratch)
        except AssertionError as error:
            assert "0002.txt" in str(error)
        else:
            raise AssertionError("same-size edited stdout was accepted")
        sample.write_bytes(baseline)
        assert verify(scratch)[1] == verify(folder)[1]
        record = json.loads((scratch / "0003.txt").read_bytes())
        log = (scratch / "0004.txt").read_text()
        for selected, restored in ((record["test"] + " changed", True), (record["test"], False)):
            try:
                check_result(log, selected, restored)
            except ValueError as error:
                assert "Expected exactly one" in str(error)
            else:
                raise AssertionError("Wrong case or phase matched")


if __name__ == "__main__":
    options = argparse.ArgumentParser(description=__doc__)
    options.add_argument("--write", action="store_true")
    options.add_argument("--controls", action="store_true")
    args = options.parse_args()
    streams, counts = verify(FOLDER)
    body = review(streams)
    ledger = AUDIT / "collector-pair-claims.tsv.gz"
    if args.write:
        ledger.write_bytes(gzip.compress(body, mtime=0))
    else:
        assert gzip.decompress(ledger.read_bytes()) == body
    if args.controls:
        controls(FOLDER)
    print(json.dumps({**counts, "classified_ranges": body.count(b"\n") - 1}))
