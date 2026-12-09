"""Rebuild five historical report tables from the retained compiler's machine records."""
import argparse
import csv
import gzip
import hashlib
import io
import json
import re
import subprocess
from pathlib import Path

AUDIT = Path(__file__).resolve().parent
ROOT = AUDIT.parent.parent
BASE = json.loads((AUDIT / "protocol.json").read_text())["baseline"]
REPORT = Path("openspec/changes/automatic-trusted-activation/verify.md")
ORIGINAL = subprocess.check_output(["git", "show", f"{BASE}:{REPORT}"], cwd=ROOT).decode().splitlines()
CURRENT = (ROOT / REPORT).read_text()
READINGS = {}
SCOPED = {
    "config-roots": ["format-write", "green-restored-compiler", "green-restored-core", "green-restored-type-roots",
                     "green-restored-config-roots", "type-focused", "type-dash-lib"],
    "base-url": ["format", "green-restored-compiler", "green-restored-base-url", "green-restored-type-roots",
                 "green-restored-config-roots", "green-restored-core", "type-focused", "type-dash-lib"],
}


def original_table(heading, first_column):
    start, = [i for i, line in enumerate(ORIGINAL) if line.startswith(heading)]
    end = next((i for i in range(start + 1, len(ORIGINAL)) if ORIGINAL[i].startswith("## ")), len(ORIGINAL))
    header, = [i for i in range(start, end) if ORIGINAL[i].startswith("| " + first_column + " ")]
    last = next(i for i in range(header + 2, end) if not ORIGINAL[i].startswith("|"))
    return header, last


def record(line, kind, owner, reading):
    assert line + 1 not in READINGS
    READINGS[line + 1] = (kind, str(owner), reading)


def packet(option, title, header, check_header=None):
    folder = REPORT.parent / "evidence" / f"retained-{option}-2026-10-17"
    ledger = folder / "fault-ledger.json"
    faults = json.loads((ROOT / ledger).read_bytes())
    heading = "## Effective " + (title if option == "literal-paths" else "retained " + title) + " "
    first, last = original_table(heading, header)
    assert last - first - 2 == len(faults)
    assert f"[Recorded compiler faults for {title} ({len(faults)})]({ledger.relative_to(REPORT.parent)})" in CURRENT
    for index in [first, first + 1]:
        record(index, "X", ledger, "Table structure for the recorded fault ledger.")
    peak = "peakProcessTreeKiB" if option == "config-roots" else "sampledPeakBytes"
    for index, fault in enumerate(faults, first + 2):
        cells = [s.strip().strip("`") for s in ORIGINAL[index].strip("|").split("|")]
        assert cells[:2] == [fault["fault"], fault["pattern"]]
        if len(cells) == 3:
            assert int(cells[2].replace(",", "")) == fault[peak]
        log = folder / ("fault-" + fault["fault"] + ".log")
        record(index, "R", log, "The row repeats the selected test and any listed peak from the machine ledger. The documentation gate compares it with the recorded failure output.")
    if check_header is None:
        return
    first, last = original_table(heading, check_header)
    assert f"[Recorded {title} scoped checks]({folder.relative_to(REPORT.parent)}/)" in CURRENT
    assert last - first - 2 == len(SCOPED[option])
    for index in [first, first + 1]:
        record(index, "X", folder, "Historical table labels for scoped command receipts.")
    for index, stem in enumerate(SCOPED[option], first + 2):
        check, outcome, peak_text = [s.strip() for s in ORIGINAL[index].strip("|").split("|")]
        receipt = folder / (stem + (".log.json" if option == "config-roots" else ".receipt.json"))
        observation = json.loads((ROOT / receipt).read_bytes())
        assert observation["exitCode"] == 0 and observation[peak] == int(peak_text.replace(",", ""))
        if option == "base-url":
            assert check == stem
        log = (ROOT / folder / (stem + ".log")).read_text()
        if outcome != "exit 0":
            matches = re.fullmatch(r"(\d+) pass(?:, | / )(\d+) assertions", outcome)
            assert matches
            for count, label in [(matches[1], "pass"), ("0", "fail"), (matches[2], "expect() calls")]:
                assert len(re.findall(r"^ +" + count + " " + re.escape(label) + "$", log, re.M)) == 1
        record(index, "R", receipt, f"Saved {stem} receipt reproduces the reported peak and exit. Any asserted Bun pass and assertion counts also agree with its log.")


def archive():
    folder = ROOT / REPORT.parent / "evidence/retained-literal-paths-2026-10-17"
    manifest = json.loads((folder / "normalized-log-provenance.json").read_bytes())
    assert set(manifest) == {p.name for p in folder.glob("*.log")}
    assert {m["rawArchive"] for m in manifest.values()} == {p.name for p in folder.glob("*.raw.gz")}
    for name, meta in manifest.items():
        assert meta["rawArchive"] == name + ".raw.gz"
        packed = (folder / meta["rawArchive"]).read_bytes()
        raw = gzip.decompress(packed)
        display = (folder / name).read_bytes()
        assert hashlib.sha256(packed).hexdigest() == meta["archiveSha256"]
        for prefix, value in [("raw", raw), ("display", display)]:
            assert hashlib.sha256(value).hexdigest() == meta[prefix + "Sha256"]
            assert len(value) == meta[prefix + "Bytes"]
        assert display == ("\n".join(line.rstrip(" \t\r\n") for line in raw.decode().splitlines()).rstrip("\n") + "\n").encode()
    return len(manifest)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    packet("config-roots", "rootDirs", "Injected fault", "Command scope")
    packet("base-url", "baseUrl", "Fault", "Check")
    packet("literal-paths", "literal TypeScript paths", "Injected production fault")
    logs = archive()
    with (AUDIT / "files.tsv").open() as stream:
        file_id, = [r["file_id"] for r in csv.DictReader(stream, delimiter="\t")
                    if r["path"] == str(REPORT) and r["snapshot"] == "baseline"]
    output = io.StringIO()
    writer = csv.writer(output, delimiter="\t", lineterminator="\n")
    writer.writerow("file_id start_byte end_byte first_line last_line coverage owner reading class initial_class".split())
    included = set()
    with gzip.open(AUDIT / "claims.tsv.gz", "rt") as stream:
        for row in csv.DictReader(stream, delimiter="\t"):
            line = int(row["start_line"])
            if row["file_id"] != file_id or row["end_line"] != str(line) or line not in READINGS:
                continue
            kind, owner, reading = READINGS[line]
            writer.writerow([file_id, row["start_byte"], row["end_byte"], line, line, "qualified", owner, reading, kind, row["class"]])
            included.add(line)
    assert included == set(READINGS)
    path = AUDIT / "retained-compiler-tables.tsv.gz"
    if args.write:
        path.write_bytes(gzip.compress(output.getvalue().encode(), mtime=0))
    assert gzip.decompress(path.read_bytes()) == output.getvalue().encode()
    print(f"74 fault rows, 15 scoped checks, {logs} archived logs, {len(included)} historical table lines")


if __name__ == "__main__":
    main()
