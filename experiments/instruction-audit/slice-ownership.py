"""Reproduce the plan's historical owned-path reader and its revised shell invocation."""

import argparse
import csv
import gzip
import hashlib
import io
import os
from pathlib import Path
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
PLAN = Path("docs/superpowers/plans/2026-09-25-batch-7/140-3-di-bag-migration.md")
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"


def replay():
    original = subprocess.check_output(["git", "show", f"{BASE}:{PLAN}"], cwd=ROOT)
    _, body = original.split(b"#### The owned paths of slice 2\n", 1)
    listing = body.split(b"```text\n", 1)[1].split(b"```\n", 1)[0]
    start = original.index(listing)
    names = listing.decode().splitlines()
    changed = subprocess.check_output(
        ["git", "diff", "--name-only", "353d08b1c1f3c1f984e90dc8c38858984bb137b8",
         "fa2a3911f513384470a72f04ed780356970766d2"], cwd=ROOT
    ).decode().splitlines()
    assert [p for p in changed if p not in {str(PLAN), "openspec/changes/migrate-di-bag/verify.md"}] == names
    extra = {"openspec/changes/migrate-di-bag/tasks.md", "package.json", "bun.lock",
             "apps/wbs/fe-01/src/modules/preferences/contract.ts", "tools/tool-devsync/src/toolchain-pins.test.ts"}
    codemod = ("\n".join(n for n in names if n not in extra) + "\n").encode()
    assert len(codemod.splitlines()) == 77
    assert hashlib.sha256(codemod).hexdigest() == "900a70bbaf29c7a62721a11c29eaa082c73cc0c5d896e5ba2e0b9dcc32471590"
    with tempfile.TemporaryDirectory() as directory:
        work = Path(directory)
        evidence = work / "evidence"
        evidence.mkdir()
        inputs = evidence / "codemod-paths.txt"
        inputs.write_bytes(codemod)
        subprocess.run(["bash", ROOT / PLAN.parent / "unpack-di-bag-patches.sh", work], check=True)
        current = (ROOT / PLAN).read_text()
        command = current[current.index("  bun docs/superpowers/plans/2026-09-25-batch-7/slice-paths.ts"):]
        command = command[:command.index('  test "$(wc -l')]
        def run():
            return subprocess.run(["bash", "-eu", "-o", "pipefail", "-c", command], cwd=ROOT,
                                  env={**os.environ, "TMPDIR": directory}, capture_output=True)
        assert run().returncode == 0
        assert (evidence / "owned-expected.txt").read_bytes() == listing
        inputs.write_bytes(codemod.replace(b"boot.ts\n", b"boot-other.ts\n", 1))
        failed = run()
        assert failed.returncode and b"path set digest" in failed.stderr
        assert (evidence / "owned-expected.txt").read_bytes() == b""
    return start, start + len(listing), original


def ledger():
    start, end, original = replay()
    with (HERE / "files.tsv").open() as source:
        entry, = [r for r in csv.DictReader(source, delimiter="\t") if r["path"] == str(PLAN) and r["snapshot"] == "baseline"]
    out = io.StringIO()
    writer = csv.writer(out, delimiter="\t", lineterminator="\n")
    writer.writerow("file_id start_byte end_byte first_line last_line scope owner observation class initial".split())
    with gzip.open(HERE / "claims.tsv.gz", "rt") as source:
        for row in csv.DictReader(source, delimiter="\t"):
            lo, hi = int(row["start_byte"]), int(row["end_byte"])
            if row["file_id"] == entry["file_id"] and start <= lo < hi <= end:
                assert original[lo:hi].decode().strip() in original[start:end].decode().splitlines()
                writer.writerow([row["file_id"], lo, hi, row["start_line"], row["end_line"],
                                 "qualified", str(PLAN.parent / "slice-paths.ts"),
                                 "Byte-identical member of the generated 82-path set, independently matched to the rehearsal diff.",
                                 "R", row["class"]])
    return out.getvalue().encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    raw = ledger()
    target = HERE / "slice-ownership-claims.tsv.gz"
    if args.write:
        target.write_bytes(gzip.compress(raw, mtime=0))
    assert gzip.decompress(target.read_bytes()) == raw
    print(f"Generated all 82 original paths from 77 codemod paths and 3 patches. Audited {len(raw.splitlines()) - 1} ranges.")
