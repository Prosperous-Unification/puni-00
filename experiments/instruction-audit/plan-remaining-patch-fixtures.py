"""Compare each executable reader in the seven historical packets with its replacement."""
import argparse
import gzip
import hashlib
import re
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
PLANS = Path("docs/superpowers/plans")
FRONTEND = PLANS / "2026-09-21-batch-6"
READER = FRONTEND / "read-frontend-plan-patches.sh"
LEDGER = Path(__file__).with_name("plan-remaining-patch-members.tsv.gz")
# Packet name, code, mutations, TS editors, proof records, first-patch preimage.
PACKETS = [
    ("050-7-e2a-hmr-amendment", 6, 0, 0, 0, "474be8df"),
    ("050-7-f1-theme-hook-model", 17, 0, 0, 0, "474be8df"),
    ("050-7-j-project-runtime", 9, 23, 2, 23, "a687bf389"),
    ("050-7-k-log-out", 6, 13, 0, 13, "153e9d224"),
    ("050-7-l-isolated-checks-and-architecture", 11, 33, 0, 35, "1286e71e5"),
    ("050-7-m-project-replacement", 6, 13, 0, 13, "1e230a984"),
    ("140-1-2-report-libraries-migration", 5, 13, 0, 11, "70c6f0652"),
]
PATCHES = rb"""^ *awk -v out="\$(?:(TMPDIR|work)/(patches|mutations)|(patches))" '(.*?)^ *' "\$packet"$"""
EDITORS = rb"""^ *awk -v one="\$(TMPDIR|work)/suites-over-client.ts" -v two="\$\1/table-regions.ts" '(.*?)^ *' "\$packet"$"""
CURRENT = rb'^ *bash "\$\(dirname -- "\$packet"\)/([^"]+)" "\$packet" "\$(\w+)" ([\w-]+)$'
TABLE = rb"""^awk -v want="### \$section " '(.*?)^' "\$packet" """
FLAGS = re.M | re.S


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def read(args, payload=None, cwd=None):
    return subprocess.check_output(args, input=payload, cwd=cwd)


def snapshot(folder):
    return {p.relative_to(folder).as_posix(): p.read_bytes() for p in folder.rglob("*") if p.is_file()}


def sites(raw):
    original = {}
    for variable, group, flat, program in re.findall(PATCHES, raw, FLAGS):
        key = (variable or flat, group or b"flat-patches")
        require(key not in original, key)
        original[key] = program
    for variable, program in re.findall(EDITORS, raw, FLAGS):
        original[variable, b"editors"] = program
    return original


def native(folder, group, program, raw):
    if group == b"editors":
        args = ["-v", "one=" + str(folder / "suites-over-client.ts"),
                "-v", "two=" + str(folder / "table-regions.ts")]
    else:
        target = folder if group == b"flat-patches" else folder / group.decode()
        target.mkdir(exist_ok=True)
        args = ["-v", "out=" + str(target)]
    read(["awk", *args, program], raw)


def proof_records(raw, current, expected):
    table = re.findall(TABLE, raw, FLAGS)
    require(re.findall(TABLE, current, FLAGS) == table, "proof metadata reader changed")
    if not expected:
        require(not table, "unexpected proof reader")
        return
    program, = table
    sections = re.findall(rb"^### (8\.\d+) ", raw, re.M)
    count = 0
    for section in sections:
        cmd = ["awk", "-v", b"want=### " + section + b" ", program]
        records = read(cmd, raw)
        require(records == read(cmd, current), section)
        lines = records.splitlines()
        require(lines and len(lines) % 4 == 0, section)
        count += len(lines) // 4
    require(count == expected, count)


def check_double(payload, base, parent):
    """The append regression is observable by Git itself on slice 1's real input."""
    tree = parent / "preimage"
    tree.mkdir()
    read(["git", "init", "-q"], cwd=tree)
    for name in set(re.findall(rb"^--- a/([^\n]+)$", payload, re.M)):
        file = tree / name.decode()
        file.parent.mkdir(parents=True, exist_ok=True)
        file.write_bytes(read(["git", "show", base + ":" + name.decode()]))
    read(["git", "apply", "--check", "-"], payload, tree)
    fault = subprocess.run(["git", "apply", "--check", "-"], cwd=tree, input=payload * 2, capture_output=True)
    require(fault.returncode == 1, f"{base}: doubled patch unexpectedly usable")


def verify(spec, parent):
    stem, code, mutations, editors, records, base = spec
    packet, = PLANS.glob("*/" + stem + ".md")
    source = read(["git", "rev-parse", BASE + ":" + str(packet)]).decode().strip()
    raw = read(["git", "cat-file", "blob", source])
    current = packet.read_bytes()
    old = sites(raw)
    revised = {(v, g): (packet.parent / script.decode()).resolve()
               for script, v, g in re.findall(CURRENT, current, re.M)}
    require(old.keys() == revised.keys() and all(p == READER.resolve() for p in revised.values()), stem)
    require(len(old) == len(re.findall(CURRENT, current, re.M)), stem)
    folder = parent / stem
    folder.mkdir()
    # A flat layout belongs only to e2a and the editor stage only to j.
    for unsupported, allowed in [(b"flat-patches", stem.startswith("050-7-e2a-")), (b"editors", editors > 0)]:
        if not allowed:
            failed = subprocess.run(["bash", READER, packet, folder, unsupported], capture_output=True)
            require(failed.returncode == 2 and not snapshot(folder), (stem, unsupported))
    oracle = {}
    for (variable, group), program in old.items():
        previous = folder / (variable + group + b"-before").decode()
        reopened = folder / (variable + group + b"-after").decode()
        previous.mkdir()
        reopened.mkdir()
        for dest in [previous, reopened]:
            (dest / "unrelated").write_bytes(b"keep")
        for attempt in (1, 2):
            native(previous, group, program, raw)
            read(["bash", revised[variable, group], packet, reopened, group])
            historical = snapshot(previous)
            observed = snapshot(reopened)
            require(historical.pop("unrelated") == observed.pop("unrelated") == b"keep", stem)
            if attempt == 1:
                require(historical == observed and observed, (stem, variable, group))
                first = observed
            else:
                copies = 2 if group != b"editors" and b"print >>" in program else 1
                require(historical == {k: v * copies for k, v in first.items()}, (stem, "original retry"))
                require(observed == first, (stem, "current retry"))
        for name, body in first.items():
            member = "patches/" + name if group == b"flat-patches" else name
            require(oracle.setdefault(member, body) == body, (stem, member))
    require(sum(n.startswith("patches/") for n in oracle) == code and
            sum(n.startswith("mutations/") for n in oracle) == mutations and
            len(oracle) == code + mutations + editors, stem)
    if b"print >>" in next(program for (_, group), program in old.items() if group in (b"patches", b"flat-patches")):
        check_double(oracle["patches/01.diff"], base, folder)
    proof_records(raw, current, records)

    # A changed adjacent archive must fail before it overwrites a prior extraction.
    archive = packet.with_name(stem + "-patches.tar.gz")
    damaged = folder / archive.name
    shutil.copyfile(archive, damaged)
    with damaged.open("ab") as stream:
        stream.write(b"fault")
    (folder / "patches").mkdir()
    saved = folder / "patches/01.diff"
    saved.write_bytes(b"previous")
    fault = subprocess.run(["bash", READER, folder / packet.name, folder, "patches"], capture_output=True)
    require(fault.returncode != 0 and saved.read_bytes() == b"previous", f"{stem}: checksum fault")
    rows = []
    for member, body in sorted(oracle.items()):
        if member.startswith("mutations/"):
            title = Path(member).stem.encode()
            section, = re.finditer(rb"^#### Proof " + title + rb"(?= )[^\n]*\n(?:(?!^#### Proof).)*?^```diff\n(.*?)^```$", raw, FLAGS)
            require(section[1] == body, (stem, member))
            start = section.start(1)
        else:
            start = raw.index(body)
            require(raw.count(body) == 1, (stem, member))
        rows.append((str(packet), source, member, str(start), str(start + len(body)), str(len(body)),
                     hashlib.sha256(body).hexdigest()))
    return rows, len(old)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="regenerate the member byte ledger")
    opts = parser.parse_args()
    all_rows = [("packet", "original_blob", "member", "start_byte", "end_byte_exclusive", "length", "sha256")]
    total_sites = 0
    with TemporaryDirectory(prefix="historical-reader-") as work:
        for packet_spec in PACKETS:
            rows, site_count = verify(packet_spec, Path(work))
            all_rows.extend(rows)
            total_sites += site_count
    content = "".join("\t".join(row) + "\n" for row in all_rows).encode()
    if opts.write:
        with LEDGER.open("wb") as stream, gzip.GzipFile(filename="", mode="wb", fileobj=stream, mtime=0) as archive:
            archive.write(content)
    require(content == gzip.decompress(LEDGER.read_bytes()), "Source/member ledger mismatch")
    print(f"{len(all_rows)-1} members, {sum(int(row[5]) for row in all_rows[1:])} original bytes, "
          f"{total_sites} historical/revised reader pairs on first and repeated reads")
