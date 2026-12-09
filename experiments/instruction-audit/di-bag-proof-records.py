"""Compare the two plan readers and both manifest views at their real shell entry points."""

import argparse
import csv
import gzip
import io
import os
import re
import shutil
import subprocess
import tarfile
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
PLAN = Path("docs/superpowers/plans/2026-09-25-batch-7/140-3-di-bag-migration.md")
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
TARGET = HERE / "di-bag-proof-claims.tsv.gz"
READER = "read-di-bag-proofs.ts"
FIXTURE = "di-bag-proof-records.tsv"


def replay(original):
    current = (REPO / PLAN).read_text()
    blocks = re.findall(r"^(`{3,4})sh\n(.*?)^\1$", current, re.M | re.S)
    records, = [s for _, s in blocks if ' records > "${TMPDIR:?}/proofs.txt"' in s]
    read_ids = re.search(r"^read_ids\(\) \{\n.*?^\}", current, re.M | re.S)[0]
    if re.findall(r'^  read_ids ([345])\n  check_faults "\${slice_ids\[@\]}"', current, re.M) != ["3", "4", "5"]:
        raise ValueError("Read IDs and check_faults must be separate commands in every slice")
    with tarfile.open(REPO / PLAN.parent / "140-3-di-bag-patches.tar.gz") as archive:
        names = set(archive.getnames())
    ranges = []
    with tempfile.TemporaryDirectory() as tmp:
        work = Path(tmp)
        parent = work / PLAN.parent
        parent.mkdir(parents=True)
        for filename in [READER, FIXTURE]:
            shutil.copy(REPO / PLAN.parent / filename, parent / filename)
        env = {**os.environ, "TMPDIR": tmp, "work": tmp, "packet": str(PLAN)}
        def shell(script):
            return subprocess.run(["bash", "-euo", "pipefail", "-c", script], cwd=work, env=env, capture_output=True)
        ids_command = lambda number: read_ids + f'\nread_ids {number}\nprintf "%s\\n" "${{slice_ids[@]}}"'
        for section, count in ((3, 10), (4, 75), (5, 74)):
            heading = original.index(f"### 8.{section-2} ".encode())
            lo = original.index(b"```text\n", heading) + 8
            hi = original.index(b"```\n", lo)
            lines = original[lo:hi].splitlines(keepends=True)
            if len(lines) != count * 6:
                raise ValueError("Baseline slice size changed")
            offset = lo
            ids = []
            for n in range(0, len(lines), 6):
                identity = lines[n].decode().strip()
                if identity in ids or f"mutations/{identity}.diff" not in names:
                    raise ValueError(f"{identity}: expected one archived case")
                ids.append(identity)
                end = offset + sum(map(len, lines[n:n+6]))
                ranges.append((offset, end, section, identity))
                offset = end
            fields = shell(records.replace('slice=3 #', f'slice={section} #'))
            listed = shell(ids_command(section))
            if fields.returncode or listed.returncode or (work / "proofs.txt").read_bytes() != original[lo:hi] or listed.stdout.decode().splitlines() != ids:
                raise ValueError(f"Slice {section} shell output differs: {fields.stderr!r}/{listed.stderr!r}")
        source = (parent / FIXTURE).read_text()
        for corrupt in ("".join(source.splitlines(keepends=True)[:1] + source.splitlines(keepends=True)[2:]),
                        source.replace("src/runtime/application-runtime.test.ts", "browser-packages.test.ts", 1)):
            (parent / FIXTURE).write_text(corrupt)
            for run in [records, ids_command(3)]:
                rejection = shell(run)
                if not rejection.returncode or rejection.stdout or b"differs from the reviewed rehearsal" not in rejection.stderr:
                    raise ValueError("Altered manifest survived a published reader")
            if (work / "proofs.txt").stat().st_size or (work / "slice-ids.txt").stat().st_size:
                raise ValueError("Rejected input emitted records")
    return ranges


def main(write):
    original = subprocess.check_output(["git", "-C", REPO, "show", f"{BASE}:{PLAN}"])
    cases = replay(original)
    with (HERE / "files.tsv").open() as stream:
        owner, = [r for r in csv.DictReader(stream, delimiter="\t") if r["snapshot"] == "baseline" and r["path"] == str(PLAN)]
    text = io.StringIO()
    writer = csv.writer(text, delimiter="\t", lineterminator="\n")
    writer.writerow("file_id start_byte end_byte first_line last_line scope owner observation class initial".split())
    with gzip.open(HERE / "claims.tsv.gz", "rt") as stream:
        for r in csv.DictReader(stream, delimiter="\t"):
            if r["file_id"] != owner["file_id"]:
                continue
            lo, hi = int(r["start_byte"]), int(r["end_byte"])
            for start, end, section, identity in cases:
                if start <= lo < hi <= end:
                    writer.writerow([r["file_id"], lo, hi, r["start_line"], r["end_line"], "qualified",
                                     str(PLAN.parent / FIXTURE), f"Slice {section}, case {identity}. Both published readers reproduce the machine record. The expected status is an input.", "R", r["class"]])
                    break
    raw = text.getvalue().encode()
    if write:
        TARGET.write_bytes(gzip.compress(raw, mtime=0))
    if raw != gzip.decompress(TARGET.read_bytes()):
        raise ValueError("Manifest claim ledger differs")
    print(f"{len(cases)} ordered cases, {sum(b-a for a,b,_,_ in cases)} original bytes, {len(raw.splitlines())-1} source ranges")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--write", action="store_true")
    main(cli.parse_args().write)
