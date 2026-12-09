"""From the repository root: python3 experiments/instruction-audit/plan-patch-historical.py
Add --members for each patch, its historical anchor, and its exact check mode.
"""
import argparse
import collections
import hashlib
import re
import subprocess
import tempfile
from pathlib import Path


def git(cwd, *args, payload=None, check=True):
    return subprocess.run(
        ["git", *args], cwd=cwd, input=payload, capture_output=True, check=check
    )


def require(condition, message):
    if not condition:
        raise ValueError(message)


def paths(patch):
    pairs = re.findall(rb"^diff --git a/(\S+) b/(\S+)$", patch, re.M)
    require(pairs and len(pairs) == patch.count(b"diff --git "), "Unexpected diff headers")
    names = set()
    for old, new in pairs:
        path = Path(old.decode())
        require(old == new and not path.is_absolute() and ".." not in path.parts, str(path))
        require(path not in names, f"Repeated patch path {path}")
        names.add(path)
    return names


def snapshot(repo, base, payloads, cwd):
    """Copy only historical Git blobs touched by these patches, including absent preimages."""
    cwd.mkdir()
    git(cwd, "init", "-q")
    selected = set().union(*(paths(patch) for patch in payloads))
    entries = git(repo, "ls-tree", "-rz", base, "--", *sorted(selected)).stdout
    for entry in filter(None, entries.split(b"\0")):
        meta, name = entry.split(b"\t")
        mode, kind, oid = meta.split()
        relative = Path(name.decode())
        require(relative in selected and kind == b"blob" and mode == b"100644", str(relative))
        target = cwd / relative
        target.parent.mkdir(exist_ok=True, parents=True)
        target.write_bytes(git(repo, "cat-file", "blob", oid.decode()).stdout)
    return cwd


def apply(cwd, payload, *flags, succeeds=True):
    reply = git(cwd, "apply", *flags, "-", payload=payload, check=False)
    require((reply.returncode == 0) == succeeds,
            f"git apply {' '.join(flags)}: exit {reply.returncode}: {reply.stderr.decode()}")


def residual_ids(cwd, patch, side):
    """7.3 contains original prefix IDs for both the codemod preimage and its red test tree."""
    blocks = re.split(rb"(?=^diff --git )", patch, flags=re.M)[1:]
    require(len(blocks) == 33, "Expected 33 indexed residual test paths")
    mismatches = set()
    for block in blocks:
        path, = paths(block)
        match = re.search(rb"^index ([a-f0-9]{9})\.\.([a-f0-9]{9}) ", block, re.M)
        require(match is not None, f"Missing historical blob IDs: {path}")
        oid = git(cwd, "hash-object", "--", path).stdout.strip()
        if not oid.startswith(match.group(side)):
            mismatches.add((path.as_posix(), match.group(side).decode(), oid.decode()))
    # The historical 7.3 index still names an earlier budgetOfRefusedClose implementation.
    expected = {("apps/wbs/fe-01/src/runtime/application-runtime.test.ts", "ae726b639",
                 "794141e4b044b9c7761531bacaa559e933e4ecdb")} if side == 2 else set()
    require(mismatches == expected, f"Unexpected residual blob differences: {mismatches}")


def capture(repo, temp):
    packet = repo / "docs/superpowers/plans/2026-09-25-batch-7/140-3-di-bag-migration.md"
    verification = (repo / "openspec/changes/migrate-di-bag/verify.md").read_text()
    slices = re.split(r"(?m)^## Packet 140\.3, slice ([1-5]) ", verification)[1:]
    bases = {}
    for number, entry in zip(slices[::2], slices[1::2]):
        anchor = re.search(r"(?:starting at\s+`|base=)([a-f0-9]{40})", entry)
        require(anchor and int(number) not in bases, f"Ambiguous base in slice {number}")
        bases[int(number)] = anchor[1]
    require(sorted(bases) == [1, 2, 3, 4, 5], "Missing historical slice")
    unpacked = temp / "bundle"
    unpacked.mkdir()
    subprocess.run(["bash", packet.with_name("unpack-di-bag-patches.sh"), unpacked], check=True)
    records = {}

    def record(member, number, anchor, stage, options):
        require(member not in records, f"Duplicate check: {member}")
        records[member] = (str(number), anchor, stage, options)

    sections = re.findall(r"^### 8\.([1-4]) (.+?)(?=^#{2,3} |\Z)", packet.read_text(), re.S | re.M)
    sections_to_slices = {"1": (3, 10), "2": (4, 81), "3": (5, 74), "4": (3, 4)}
    for section, body in sections:
        number, count = sections_to_slices[section]
        ids = re.findall(r"^#### Proof ([\w-]+)$", body, re.M)
        entries = [f"mutations/{name}.diff" for name in ids]
        require(len(entries) == count, f"Section 8.{section} count mismatch")
        require(re.findall(r"^`(mutations/[\w-]+\.diff)`$", body, re.M) == entries,
                f"Section 8.{section} member references disagree with proof IDs")
        payloads = [(unpacked / name).read_bytes() for name in entries]
        cwd = snapshot(repo, bases[number], payloads, temp / ("proof-" + section))
        for name, patch in zip(entries, payloads):
            apply(cwd, patch, "--unidiff-zero", "--check")
            record(name, number, bases[number], f"section-8.{section}-slice-start", "--unidiff-zero --check")

    code = {i: (unpacked / f"patches/{i:02d}.diff").read_bytes() for i in range(1, 8)}
    for i, number in enumerate((1, 2, 2, 2, 3, 4, 5), start=1):
        cwd = snapshot(repo, bases[number], [code[i]], temp / f"code-{i}")
        apply(cwd, code[i], "--check", succeeds=i not in (3, 4))
        if i not in (3, 4):
            record(f"patches/{i:02d}.diff", number, bases[number], "slice-start", "--check")

    # The commit starting slice 3 is slice 2's recorded green result. Recover its uncommitted
    # residual stages in reverse order, then replay them with the original contextual checks.
    cwd = snapshot(repo, bases[3], [code[3], code[4]], temp / "after-codemod")
    touched = paths(code[3]) | paths(code[4])
    before = {path: hashlib.sha256((cwd / path).read_bytes()).digest() for path in touched}
    production = paths(code[4])
    require(len(production) == 25, "Expected 25 production residual paths")
    for i in (4, 3):
        apply(cwd, code[i], "--reverse", "--check")
        apply(cwd, code[i], "--reverse")
        if i == 4:
            direct = {p.as_posix() for p in production
                      if (cwd / p).read_bytes() == (temp / "code-4" / p).read_bytes()}
            require(direct == {"apps/wbs/fe-01/src/modules/preferences/contract.ts",
                               "openspec/changes/migrate-di-bag/tasks.md"},
                    f"Unexpected slice-start production preimages: {direct}")
            residual_ids(cwd, code[3], 2)
    residual_ids(cwd, code[3], 1)
    for i, stage in [(3, "reconstructed-33-old-ids-32-of-33-new-ids"), (4, "reconstructed-no-index-ids-2-of-25-start-blobs")]:
        apply(cwd, code[i], "--check")
        apply(cwd, code[i])
        record(f"patches/{i:02d}.diff", 2, bases[3], stage, "--check")
    require(all(hashlib.sha256((cwd / p).read_bytes()).digest() == digest for p, digest in before.items()),
            "Forward replay differs from recorded green blobs")
    members = {p.relative_to(unpacked).as_posix() for p in unpacked.rglob("*") if p.is_file()}
    require(len(records) == 176 and members == records.keys(), "Incomplete coverage of archive members")
    return records


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--members", action="store_true")
    args = parser.parse_args()
    root = Path(git(Path.cwd(), "rev-parse", "--show-toplevel").stdout.decode().strip())
    with tempfile.TemporaryDirectory(prefix="plan-patch-historical-") as directory:
        rows = capture(root, Path(directory))
    if args.members:
        print("member", "slice", "anchor_commit", "preimage", "git_apply_check", sep="\t")
        for name, evidence in sorted(rows.items()):
            print(name, *evidence, sep="\t")
    else:
        print("slice", "anchor_commit", "preimage", "git_apply_check", "passed", sep="\t")
        for evidence, count in sorted(collections.Counter(rows.values()).items()):
            print(*evidence, count, sep="\t")
