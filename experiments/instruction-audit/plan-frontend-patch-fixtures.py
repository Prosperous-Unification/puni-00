"""Replay packet f2/g/i's historical awk and current Bash readers, including directory reuse."""
import argparse
import gzip
import hashlib
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

DIRECTORY = Path("docs/superpowers/plans/2026-09-21-batch-6")
LEDGER = Path(__file__).with_name("plan-frontend-patch-members.tsv.gz")
PACKETS = [
    ("050-7-f2-delivery-call-sites", "b19f4205ee499588930bcdecf16090da9e059c66", "bff2b0af428430b98f6e2ee76f9670dc0a02a8d8", 22, 33),
    ("050-7-g-project-prerequisites", "3360ca7bd32f30777b1d19b76a414b45e86dce1e", "1f1264c162baddc250bb391557ad38ae5fa982de", 17, 43),
    ("050-7-i-session-runtime", "7fe4ddef2071fe2a885155794093a53f5e2fd6f8", "c9c99f0acce38c93ee70d15cf54563816b2c4a0b", 9, 24),
]


def require(ok, context):
    if not ok:
        raise ValueError(context)


def run(args, payload=None, cwd=None):
    return subprocess.run(args, cwd=cwd, input=payload, stdout=subprocess.PIPE, check=True).stdout


def members(root):
    return {file.relative_to(root).as_posix(): file.read_bytes() for file in root.rglob("*.diff")}


def applicability(base, payload, cwd):
    """One real slice-1 preimage distinguishes retry output that no longer applies as one patch."""
    cwd.mkdir()
    run(["git", "init", "-q"], cwd=cwd)
    for name in re.findall(rb"^--- a/(\S+)$", payload, re.M):
        path = cwd / name.decode()
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(run(["git", "show", base + ":" + name.decode()]))
    for content, status in [(payload, 0), (payload + payload, 1)]:
        completed = subprocess.run(["git", "apply", "--check", "-"], cwd=cwd, input=content, capture_output=True)
        require(completed.returncode == status, f"{base}: expected {status}, got {completed.returncode}")


def compare(packet, blob, base, ncode, nfault, temp):
    path = DIRECTORY / (packet + ".md")
    raw = run(["git", "cat-file", "blob", blob])
    current = path.read_bytes()
    rows = []
    oracle = None
    for where in [b"TMPDIR", b"work"]:
        pair = []
        for variant in ("old", "new"):
            destination = temp / (packet + where.decode() + variant)
            for kind in ("patches", "mutations"):
                (destination / kind).mkdir(parents=True)
            sentinel = destination / "patches/other-record"
            sentinel.write_bytes(b"retained")
            first = {}
            for attempt in (1, 2):
                for kind in ["patches", "mutations"]:
                    if variant == "old":
                        reader = rb'''^ *awk -v out="\$''' + where + b"/" + kind.encode() + rb'''" '(.*?)^ *' "\$packet"$'''
                        program, = re.findall(reader, raw, re.S | re.M)
                        run(["awk", "-v", "out=" + str(destination / kind), program], raw)
                    else:
                        reader = rb'''^ *bash "\$\(dirname -- "\$packet"\)/([\w-]+\.sh)" "\$packet" "\$''' + where + b'" ' + kind.encode() + b"$"
                        script, = re.findall(reader, current, re.M)
                        require(script == b"read-frontend-plan-patches.sh", str(script))
                        run(["bash", path.with_name(script.decode()), path, destination, kind])
                observed = members(destination)
                require(sentinel.read_bytes() == b"retained", str(sentinel))
                if attempt == 1:
                    first = observed
                else:
                    expected = {k: v * (2 if variant == "old" else 1) for k, v in first.items()}
                    require(observed == expected, f"{packet}: unexpected retry behavior")
            pair.append(first)
        require(pair[0] == pair[1], f"{packet} {where}: changed member path or first-read bytes")
        if oracle is not None:
            require(oracle == pair[1], f"{packet}: native readers disagree")
        oracle = pair[1]
    require(sum(n.startswith("patches/") for n in oracle) == ncode and len(oracle) == ncode + nfault, packet)
    applicability(base, oracle["patches/01.diff"], temp / (packet + "-check"))
    for name, body in sorted(oracle.items()):
        start = raw.index(body)
        require(raw.count(body) == 1, f"{packet} {name}: ambiguous source bytes")
        rows.append([str(path), blob, name, str(start), str(start + len(body)), str(len(body)),
                     hashlib.sha256(body).hexdigest()])
    # The separate executable reader consumes the four-line proof-table records at each slice.
    table = rb'''^awk -v want="### \$section " '(.*?)^' "\$packet"'''
    original, = re.findall(table, raw, re.S | re.M)
    require(re.findall(table, current, re.S | re.M) == [original], "Proof-table reader changed")
    slices = re.findall(rb"^### (8\.\d+) ", raw, re.M)
    count = 0
    for section in slices:
        cmd = ["awk", "-v", b"want=### " + section + b" ", original]
        before = run(cmd, raw)
        require(before == run(cmd, current), f"Changed {packet} {section} proof records")
        lines = before.splitlines()
        require(len(lines) % 4 == 0, "Malformed proof table")
        count += len(lines) // 4
    require(count == nfault, f"Expected {nfault} fault records, found {count}")
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write", action="store_true", help="regenerate the member byte ledger")
    opts = parser.parse_args()
    header = ["packet", "original_blob", "member", "start_byte", "end_byte_exclusive", "length", "sha256"]
    with TemporaryDirectory(prefix="frontend-patch-readers-") as work:
        rows = [r for packet in PACKETS for r in compare(*packet, Path(work))]
    content = "".join("\t".join(row) + "\n" for row in [header, *rows]).encode()
    if opts.write:
        with LEDGER.open("wb") as stream, gzip.GzipFile(filename="", mode="wb", fileobj=stream, mtime=0) as z:
            z.write(content)
    require(content == gzip.decompress(LEDGER.read_bytes()), "Member ledger differs from native readers")
    print(f"{len(rows)} members, {sum(int(r[5]) for r in rows)} original bytes, "
          "six original/revised reader pairs checked on first and repeated reads")
