"""Compare packet 050.7h's original awk outputs with the two installed fixture readers."""
import argparse
import hashlib
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory

PACKET = Path("docs/superpowers/plans/2026-09-21-batch-6/050-7-h-project-api-ports.md")
ORIGINAL = "34beeff7e1a1d5448bc3227470902d762c35b08f"
TABLE = rb'''^awk -v want="### \$section " '(.*?)^' "\$packet"'''
END = ["# The twenty default-tier files", "  # A real repository holding exactly the base tree"]


def run(args, payload=None):
    return subprocess.run(args, input=payload, stdout=subprocess.PIPE, check=True).stdout


def require(condition, message):
    if not condition:
        raise ValueError(message)


def extract_segment(text, number):
    prefix = [b'\nmkdir -p "$TMPDIR/patches" "$TMPDIR/mutations"',
              b'\n  mkdir -p "$work/patches" "$work/mutations" "$work/tree"'][number]
    require(text.count(prefix) == text.count(END[number].encode()) == 1, "Ambiguous extraction site")
    return text.split(prefix, 1)[1].split(END[number].encode(), 1)[0]


def readers(raw, current, temp, number):
    expected = temp / f"old-{number}"
    actual = temp / f"new-{number}"
    for folder in ["patches", "mutations"]:
        (expected / folder).mkdir(parents=True)
    actual.mkdir()
    # Execute awk only from the immutable original Git blob. Each site has two named diff writers
    # and a stdout writer for the TypeScript file. Preserve awk's trailing newlines.
    programs = re.findall(rb'''^ *awk(?: -v out="\$(?:TMPDIR|work)/(patches|mutations)")? '(.*?)^ *' "\$packet"''',
                          extract_segment(raw, number), re.M | re.S)
    require([folder for folder, _ in programs] == [b"patches", b"", b"mutations"],
            "Expected three original awk programs")
    for folder, program in programs:
        args = ["-v", "out=" + str(expected / folder.decode())] if folder else []
        output = run(["awk", *args, program], raw)
        if not folder:
            (expected / "markers-memo.ts").write_bytes(output)

    var = [b"TMPDIR", b"work"][number]
    lookup = rb'^ *bash "\$\(dirname -- "\$packet"\)/([\w-]+\.sh)" "\$' + var + b'"$'
    loader, = re.findall(lookup, extract_segment(current, number), re.M)
    run(["bash", PACKET.with_name(loader.decode()), actual])
    def files(root):
        return {p.relative_to(root).as_posix(): p.read_bytes() for p in root.rglob("*") if p.is_file()}
    oracle = files(expected)
    require(len(oracle) == 23 and files(actual) == oracle, f"Different member names or bytes at site {number}")
    return oracle


def main():
    options = argparse.ArgumentParser(description=__doc__)
    options.add_argument("--members", action="store_true", help="emit pinned Markdown payload byte ranges")
    args = options.parse_args()
    raw = run(["git", "cat-file", "blob", ORIGINAL])
    current = PACKET.read_bytes()
    with TemporaryDirectory(prefix="plan-project-ports-") as work:
        first, second = [readers(raw, current, Path(work), i) for i in (0, 1)]
    require(first == second, "The two published readers disagree")
    programs = [re.findall(TABLE, text, re.S | re.M) for text in (raw, current)]
    require(len(programs[0]) == 1 and programs[0] == programs[1], "Proof-table extractor changed")
    for i, count in enumerate([9, 1, 3], start=1):
        cmd = ["awk", "-v", f"want=### 8.{i} ", programs[0][0]]
        rows = run(cmd, raw)
        require(len(rows.splitlines()) == 4 * count and rows == run(cmd, current),
                f"Changed four-line fault records in section 8.{i}")
    if args.members:
        print("member", "original_blob", "start_byte", "end_byte_exclusive", "bytes", "sha256", sep="\t")
        for name, payload in sorted(first.items()):
            start = raw.index(payload)
            require(raw.count(payload) == 1, f"Ambiguous byte locator for {name}")
            print(name, ORIGINAL, start, start + len(payload), len(payload),
                  hashlib.sha256(payload).hexdigest(), sep="\t")
    else:
        print(f"Both readers matched all 23 files ({sum(map(len, first.values()))} bytes); "
              "all 13 four-line fault records matched.")


if __name__ == "__main__":
    main()
