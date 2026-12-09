"""Replay the pinned OpenSpec task registry and compare the two revised introductions."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import csv
import gzip
from hashlib import sha256
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tarfile
import tempfile

BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
CHANGES = {"dual-optimized-scheduler": "TASK-218", "work-item-deadline": "TASK-240"}


def revised(change, original):
    ticket = CHANGES[change]
    old = (
        "TDD slices for the change described in `proposal.md`, `design.md` and\n"
        "`specs/scheduler-optimization/spec.md`. Every slice names the test that proves\n"
        "it; every safety check names the negative test watched failing with the check\n"
        f"removed (R5). Nothing here is implemented yet — this is the plan {ticket}\n"
        "delivers, and implementation lands as its own queue tasks."
    ).encode()
    new = (
        f"{ticket} scoped this plan. Its implementation was assigned to separate\n"
        "queue tasks. The change's proposal, design and\n"
        "`specs/scheduler-optimization/spec.md` describe the intended behavior.\n"
        "\n"
        "The task list below records subsequent progress."
    ).encode()
    if original.count(old) != 1 or old.count(b"\n") != new.count(b"\n"):
        raise ValueError(f"Unexpected planning introduction in {change}")
    return original.replace(old, new)


def check_withdrawal(path, working, apply, openspec):
    """Compare two closed TASK-260 paragraphs while preserving complete open task text."""
    previous = path.read_bytes()
    start = b"- [x] 1.7 **WITHDRAWN"
    end = b"- [x] 1.9 Extend"

    def split(body):
        if body.count(start) != 1 or body.count(end) != 1:
            raise ValueError("Missing or ambiguous scheduler task boundaries")
        left, rest = body.split(start)
        middle, right = rest.split(end)
        return left, start + middle, end + right

    _, older, _ = split(previous)
    left, handoff, right = split(working)
    before_handoff = left + older + right
    # The intervening plan-read state cleanup was already present at this checkpoint.
    if sha256(before_handoff).hexdigest() != "c9a63a8a3090fa4e0134a7db2c3be396489c6d11d0c466a52dc00e2fc2ea6cfa" or sha256(handoff).hexdigest() != (
        "b0892232255f9be166f9c72accb8c7a37253385282d8e4c40255fad63ce69570"
    ):
        raise ValueError("Unexpected changes beyond the reviewed TASK-260 handoff")

    def observed():
        answer = apply()
        for task in answer["tasks"]:
            source = Path(task["sourcePath"])
            line = source.read_bytes().splitlines()[task.pop("line") - 1]
            task["sourceLine"] = line.decode()
        change = path.parent.name
        shown = json.loads(openspec("show", change, "--json"))
        validated = json.loads(openspec("validate", change, "--json"))
        for entry in validated["items"]:
            entry.pop("durationMs", None)
        return answer, shown, validated

    try:
        path.write_bytes(before_handoff)
        before = observed()
        path.write_bytes(working)
        if observed() != before:
            raise ValueError("Handoff changed the task registry, specification or validation")
        for number in (b"1.7", b"1.8"):
            checkbox = b"- [x] " + number + b" **WITHDRAWN"
            if handoff.count(checkbox) != 1:
                raise ValueError("Expected one checked withdrawal per task")
            path.write_bytes(left + handoff.replace(checkbox, checkbox.replace(b"[x]", b"[ ]")) + right)
            changed = apply()
            if changed["progress"]["remaining"] != before[0]["progress"]["remaining"] + 1 or not any(
                not task["done"] and task["description"].startswith(number.decode() + " **WITHDRAWN")
                for task in changed["tasks"]
            ):
                raise ValueError("OpenSpec failed to surface a reopened scheduler task")
    finally:
        path.write_bytes(previous)


def replay(bun, check_edits):
    cli = REPO / "node_modules/@fission-ai/openspec/bin/openspec.js"
    with tempfile.TemporaryDirectory(prefix="openspec-task-review-") as directory:
        scratch = Path(directory)
        workspace = scratch / "repository"
        workspace.mkdir()
        home = scratch / "home"
        home.mkdir()
        env = {"HOME": str(home), "PATH": os.defpath, "XDG_CONFIG_HOME": str(home / "config"),
               "XDG_DATA_HOME": str(home / "data"), "OPENSPEC_TELEMETRY": "0"}
        def openspec(*args):
            return subprocess.run([bun, cli, *args], cwd=workspace, env=env, check=True,
                                  stdout=subprocess.PIPE, stderr=subprocess.PIPE).stdout
        if openspec("--version").strip() != b"1.14.3" or subprocess.check_output([bun, "--version"]).strip() != b"1.4.4":
            raise ValueError("Expected OpenSpec 1.14.3 and Bun 1.4.4")
        archive = scratch / "source.tar"
        with archive.open("wb") as out:
            subprocess.run(["git", "-C", REPO, "archive", BASE, "openspec"], stdout=out, check=True)
        with tarfile.open(archive) as frozen:
            frozen.extractall(workspace, filter="data")
        listed = {entry["name"] for entry in json.loads(openspec("list", "--json"))["changes"]}
        def inspect(path):
            change = path.parent.name
            if change not in listed:
                raise ValueError(f"Not an active change: {change}")
            def apply():
                return json.loads(openspec("instructions", "apply", "--change", change, "--json"))
            body = path.read_bytes()
            answer = apply()
            if change in CHANGES:
                edited = revised(change, body)
                path.write_bytes(edited)
                if apply() != answer:
                    raise ValueError(f"Revised guidance altered CLI output: {change}")
                if check_edits:
                    working = (REPO / path.relative_to(workspace)).read_bytes()
                    if change == "dual-optimized-scheduler":
                        check_withdrawal(path, working, apply, openspec)
                    else:
                        # Later passes replaced the five-site variant list and its closed W6 journal.
                        # Pin their whole-file checkpoint and independently compare the original intro.
                        if (working.splitlines()[:20] != edited.splitlines()[:20] or
                            sha256(working).hexdigest() != "7631d998dd114e8a18fbfa00961bd5a851adc65a5a0b0bdc4acd664aeb88a20e"):
                            raise ValueError(f"Working task file differs from the reviewed correction: {change}")
            tasks = answer["tasks"]
            lines = body.splitlines()
            in_fence = set()
            fence = None
            for line_number, line in enumerate(lines, 1):
                marker = re.match(rb"^ {0,3}(`{3,}|~{3,})(.*)$", line)
                if fence is None and marker:
                    fence = marker[1]
                elif fence is not None and marker and marker[1].startswith(fence) and not marker[2].strip():
                    fence = None
                elif fence is not None:
                    in_fence.add(line_number)
            digest = sha256()
            in_file = fenced = 0
            for task in tasks:
                source = Path(task["sourcePath"]).relative_to(workspace)
                line = task["line"]
                if workspace / source == path:
                    in_file += 1
                    fenced += line in in_fence
                identity = [task["id"], str(source), line, task["description"], task["done"]]
                digest.update(json.dumps(identity, ensure_ascii=False, separators=(",", ":")).encode() + b"\n")
            p = answer["progress"]
            return [str(path.relative_to(workspace)), sha256(body).hexdigest(), len(body), answer["schemaName"],
                    answer["state"], p["total"], p["complete"], p["remaining"], in_file,
                    len(tasks)-in_file, fenced, digest.hexdigest()]
        paths = sorted(workspace.glob("openspec/changes/*/tasks.md"))
        with ThreadPoolExecutor(max_workers=4) as pool:
            rows = list(pool.map(inspect, paths))
    out = io.StringIO()
    writer = csv.writer(out, delimiter="\t", lineterminator="\n")
    writer.writerow(["path", "sha256", "bytes", "schema", "state", "total", "complete", "remaining",
                     "listed_in_file", "listed_elsewhere", "listed_in_fences", "task_identity_sha256"])
    writer.writerows(rows)
    return out.getvalue().encode()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bun", required=True)
    parser.add_argument("--write", action="store_true")
    parser.add_argument("--check-edits", action="store_true")
    args = parser.parse_args()
    expected = replay(args.bun, args.check_edits)
    receipt = HERE / "task-review-native.tsv.gz"
    if args.write:
        receipt.write_bytes(gzip.compress(expected, mtime=0))
    elif gzip.decompress(receipt.read_bytes()) != expected:
        raise SystemExit("Task registry receipt differs")
    print(f"Verified {len(expected.splitlines())-1} files and source-located task identities")
