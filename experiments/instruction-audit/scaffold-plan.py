"""Replay the bootstrap plan reduction against its original task tracker and native OpenSpec."""

import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

REPO = Path(__file__).resolve().parents[2]
BASE = "646f8bdd175eeb6d70ae7931bf122c8c55404ec1"
CHANGE = "scaffold-tech-setup"
DIR = Path("openspec/changes") / CHANGE
PLAN = DIR / "plan.md"
HEADING = re.compile(rb"^## Task (\d+\.\d+): .*?$", re.M)
REVIEW = b"## Self-Review Checklist (run after all tasks complete)"


def sections(plan):
    starts = list(HEADING.finditer(plan))
    result = {}
    for i, heading in enumerate(starts):
        number = heading[1].decode()
        if number in result:
            raise ValueError(f"Duplicate task {number}")
        end = starts[i + 1].start() if i + 1 < len(starts) else plan.index(REVIEW)
        result[number] = plan[heading.start():end]
    return result


def compare(original, revised, tasks):
    full, kept = sections(original), sections(revised)
    pending = {task["description"].split()[0] for task in tasks if not task["done"]}
    numbers = [task["description"].split()[0] for task in tasks]
    if len(set(numbers)) != len(numbers) or set(full) != set(numbers):
        raise ValueError("Plan and native task identities differ")
    if set(kept) != pending or any(kept[n] != full[n] for n in pending):
        raise ValueError("Pending microsteps differ from the original")
    checklist = original[original.index(REVIEW):original.index(b"## Execution Handoff")].rstrip()
    if revised[revised.index(REVIEW):].rstrip() != checklist:
        raise ValueError("Final review checklist differs")


def main():
    bun = shutil.which("bun")
    if not bun:
        raise RuntimeError("Bun is required")
    cli = REPO / "node_modules/@fission-ai/openspec/bin/openspec.js"
    revised = (REPO / PLAN).read_bytes()
    with tempfile.TemporaryDirectory(prefix="bootstrap-plan-") as directory:
        root = Path(directory)
        with subprocess.Popen(
            ["git", "-C", REPO, "archive", BASE, "openspec/schemas", "openspec/config.yaml", DIR],
            stdout=subprocess.PIPE,
        ) as archive:
            subprocess.run(["tar", "-xf", "-", "-C", root], stdin=archive.stdout, check=True)
            if archive.wait():
                raise RuntimeError("Failed to extract bootstrap change")
        env = {"PATH": os.defpath, "HOME": directory, "OPENSPEC_TELEMETRY": "0"}
        def native(*args):
            return subprocess.check_output([bun, cli, *args], cwd=root, env=env)
        if native("--version").strip() != b"1.14.3":
            raise RuntimeError("Expected the repository's OpenSpec 1.14.3")
        def apply():
            return json.loads(native("instructions", "apply", "--change", CHANGE, "--json"))
        def validation():
            run = subprocess.run([bun, cli, "validate", CHANGE, "--json"], cwd=root, env=env, capture_output=True, check=True)
            return json.loads(run.stdout)
        path = root / PLAN
        original = path.read_bytes()
        before = apply()
        original_validation = validation()
        if before["contextFiles"].get("plan") != [str(path)]:
            raise ValueError("Native apply omitted the plan")
        compare(original, revised, before["tasks"])
        missing = HEADING.search(revised)
        try:
            compare(original, revised[:missing.start()] + revised[missing.end():], before["tasks"])
        except ValueError as error:
            if str(error) != "Pending microsteps differ from the original":
                raise
        else:
            raise ValueError("A missing outstanding task escaped detection")
        path.write_bytes(revised)
        if apply() != before:
            raise ValueError("Native apply response changed")
        fresh_validation = validation()
        if fresh_validation["items"][0]["issues"] != original_validation["items"][0]["issues"]:
            raise ValueError("Native validation issues changed")
        print(f'{len(before["tasks"])} tasks, {len(sections(revised))} pending sections preserved, '
              f'{len(original)} to {len(revised)} bytes, missing task rejected')


if __name__ == "__main__":
    main()
