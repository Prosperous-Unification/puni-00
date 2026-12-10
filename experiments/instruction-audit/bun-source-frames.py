"""Locate untouched source inside Bun diagnostics using both the frame and the first stack site."""

import argparse
from bisect import bisect_right
from collections import defaultdict
import csv
from functools import lru_cache
import gzip
import io
from pathlib import Path
import re
import subprocess

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
NUMBERED = re.compile(rb"^[ \t]*(\d+) \| ?(.*)$")
STACK = re.compile(rb"\b((?:apps|libs|tools)/[^:()\n]+\.[cm]?[jt]sx?):(\d+):\d+\)?\s*$")


def frames(lines, source):
    i = 0
    while i < len(lines):
        numbered = NUMBERED.match(lines[i])
        if not numbered:
            i += 1
            continue
        first = int(numbered[1])
        start = i
        excerpt = []
        while i < len(lines) and (match := NUMBERED.match(lines[i])) and int(match[1]) == first + i - start:
            excerpt.append(match[2])
            i += 1
        if len(excerpt) < 2 or sum(map(len, excerpt)) < 60:
            continue
        if i == len(lines) or not re.fullmatch(rb"\s*\^+\s*", lines[i]):
            continue
        for line in lines[i+1:i+100]:
            if NUMBERED.match(line) or line.startswith((b"(pass)", b"(fail)")):
                break
            if not line.lstrip().startswith(b"at "):
                continue
            site = STACK.search(line)
            if site and int(site[2]) == first + len(excerpt) - 1:
                owner = site[1].decode()
                contents = source(owner)
                matches = [k for k, text in enumerate(contents)
                           if text == excerpt[0] and contents[k:k+len(excerpt)] == excerpt]
                if len(matches) == 1:
                    yield start + 1, i, owner, matches[0] + 1, first
            break


def controls():
    owner = "apps/example/src/example.test.ts"
    source = [b"  const expectedOperation = await readOperation(archive);",
              b"  expect(readCurrentOperation()).toEqual(expectedOperation);"]
    sample = [b"10 | " + source[0], b"11 | " + source[1], b"      ^", b"AssertionError",
              b"    at suite (/tmp/project/apps/example/src/example.test.ts:11:2)"]
    def check(lines, content=source):
        return list(frames(lines, lambda path: content if path == owner else []))
    assert check(sample) == [(1, 2, owner, 1, 10)]
    assert not check(sample, source + source)
    for pos, replacement in [(1, sample[1].replace(b"11 |",b"12 |")),
                             (1,sample[1].replace(b"expect",b"reject")),
                             (2,b""),(4,sample[4].replace(b":11:",b":12:")),
                             (4,sample[4].replace(b"example.test.ts",b"another.test.ts"))]:
        altered = sample.copy()
        altered[pos] = replacement
        assert not check(altered)


def ledger():
    with (HERE / "files.tsv").open() as entries:
        files = {r["path"]:r for r in csv.DictReader(entries,delimiter="\t") if r["snapshot"] == "baseline"}
    matches = {}
    with subprocess.Popen(["git","cat-file","--batch"],cwd=ROOT,stdin=subprocess.PIPE,stdout=subprocess.PIPE) as reader:
        def blob(oid):
            reader.stdin.write(oid.encode() + b"\n")
            reader.stdin.flush()
            header = reader.stdout.readline().split()
            assert header[:2] == [oid.encode(), b"blob"]
            body = reader.stdout.read(int(header[2]))
            assert reader.stdout.read(1) == b"\n"
            return body

        @lru_cache(maxsize=192)
        def source(path):
            return blob(files[path]["git_blob"]).splitlines() if path in files else []
        try:
            for path, row in files.items():
                if row["spans"] == "0" or not path.endswith((".md",".txt")):
                    continue
                body = blob(row["git_blob"])
                if b" | " not in body or b"\n      at " not in body:
                    continue
                found = list(frames(body.splitlines(),source))
                if found:
                    matches[row["file_id"]] = ([f[0] for f in found], found)
        finally:
            reader.stdin.close()
    assert reader.returncode == 0
    output = io.StringIO()
    writer = csv.writer(output, delimiter="\t",lineterminator="\n")
    writer.writerow("file_id start_byte end_byte first_line last_line scope owner observation class initial".split())
    with gzip.open(HERE / "claims.tsv.gz","rt") as entries:
        for row in csv.DictReader(entries,delimiter="\t"):
            ident = row["file_id"]
            if ident not in matches:
                continue
            first, last = int(row["start_line"]), int(row["end_line"])
            starts, found = matches[ident]
            index = bisect_right(starts, first) - 1
            if index < 0 or last > found[index][1]:
                continue
            start, end, owner, source_line, printed_line = found[index]
            observation = (f"Captured lines {start}-{end} print source lines {printed_line}-{printed_line+end-start}. "
                           f"The complete numbered excerpt matches uniquely at baseline {owner}:{source_line}.")
            writer.writerow([ident,row["start_byte"],row["end_byte"],first,last,"qualified",owner,observation,"R",row["class"]])
    return output.getvalue().encode(), sum(len(x[1]) for x in matches.values()),len(matches)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--write",action="store_true")
    args = parser.parse_args()
    controls()
    raw, count, files = ledger()
    dest = HERE / "bun-source-frame-claims.tsv.gz"
    if args.write:
        dest.write_bytes(gzip.compress(raw,mtime=0))
    assert gzip.decompress(dest.read_bytes()) == raw
    print(f"{count} uniquely matched frames in {files} files. {len(raw.splitlines())-1} whole original ranges.")
